#include "cardvec/flat_index.hpp"
#include "dot.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <limits>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#ifndef _WIN32
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace cardvec {

namespace {

constexpr char kMagic[4] = {'C', 'V', 'I', '1'};
constexpr std::int64_t kMaxSearchThreads = 8;
// Below this many database rows, the thread-spawn overhead costs more
// than it saves on a single art-crop query.
constexpr std::int64_t kMinRowsPerThread = 20000;

struct FileGuard {
    std::FILE* f;
    ~FileGuard() { if (f) std::fclose(f); }
};

// Fixed-capacity top-k accumulator, kept sorted descending by score.
// k is always small (Binder searches FAISS_TOP_K=8), so linear
// insertion beats a heap in practice.
class TopK {
public:
    explicit TopK(std::int64_t k) : k_(k), scores_(k, -std::numeric_limits<float>::infinity()), labels_(k, -1) {}

    void offer(float score, std::int64_t label) {
        if (score <= scores_[k_ - 1]) return;
        std::int64_t pos = k_ - 1;
        while (pos > 0 && scores_[pos - 1] < score) {
            scores_[pos] = scores_[pos - 1];
            labels_[pos] = labels_[pos - 1];
            --pos;
        }
        scores_[pos] = score;
        labels_[pos] = label;
    }

    const std::vector<float>& scores() const { return scores_; }
    const std::vector<std::int64_t>& labels() const { return labels_; }

private:
    std::int64_t k_;
    std::vector<float> scores_;
    std::vector<std::int64_t> labels_;
};

} // namespace

FlatIndexIP::FlatIndexIP(std::int64_t dim) : dim_(dim) {
    if (dim <= 0) throw std::invalid_argument("cardvec: dim must be positive");
}

void FlatIndexIP::add(const float* xb, std::int64_t n) {
    if (n <= 0) return;
    materialize();
    data_.insert(data_.end(), xb, xb + n * dim_);
    ntotal_ += n;
}

void FlatIndexIP::search(const float* xq, std::int64_t nq, std::int64_t k,
                          float* out_scores, std::int64_t* out_labels) const {
    if (k <= 0) throw std::invalid_argument("cardvec: k must be positive");

    for (std::int64_t qi = 0; qi < nq; ++qi) {
        const float* q = xq + qi * dim_;
        float* scores_row = out_scores + qi * k;
        std::int64_t* labels_row = out_labels + qi * k;

        if (ntotal_ == 0) {
            std::fill(scores_row, scores_row + k, -std::numeric_limits<float>::infinity());
            std::fill(labels_row, labels_row + k, std::int64_t(-1));
            continue;
        }

        std::int64_t nthreads = std::min<std::int64_t>(
            {kMaxSearchThreads, ntotal_ / kMinRowsPerThread + 1,
             static_cast<std::int64_t>(std::max(1u, std::thread::hardware_concurrency()))});

        std::vector<TopK> partials(nthreads, TopK(k));
        auto worker = [&](std::int64_t tid) {
            std::int64_t begin = ntotal_ * tid / nthreads;
            std::int64_t end = ntotal_ * (tid + 1) / nthreads;
            TopK& local = partials[tid];
            for (std::int64_t row = begin; row < end; ++row) {
                float score = detail::dot(q, rows() + row * dim_, dim_);
                local.offer(score, row);
            }
        };

        if (nthreads == 1) {
            worker(0);
        } else {
            std::vector<std::thread> pool;
            pool.reserve(nthreads);
            for (std::int64_t t = 0; t < nthreads; ++t) pool.emplace_back(worker, t);
            for (auto& th : pool) th.join();
        }

        TopK merged(k);
        for (const auto& p : partials) {
            for (std::int64_t i = 0; i < k; ++i) merged.offer(p.scores()[i], p.labels()[i]);
        }
        std::copy(merged.scores().begin(), merged.scores().end(), scores_row);
        std::copy(merged.labels().begin(), merged.labels().end(), labels_row);
    }
}

void FlatIndexIP::reconstruct(std::int64_t label, float* out) const {
    if (label < 0 || label >= ntotal_) {
        throw std::out_of_range("cardvec: reconstruct label " + std::to_string(label) +
                                 " out of range [0, " + std::to_string(ntotal_) + ")");
    }
    std::copy(rows() + label * dim_, rows() + (label + 1) * dim_, out);
}

namespace {
// Paths are UTF-8 on every platform (Windows' narrow fopen would read them as the ANSI code page, which breaks
// non-ASCII user names), so open through the wide API there.
std::FILE* open_file(const std::string& utf8_path, const char* mode) {
#ifdef _WIN32
    int n = MultiByteToWideChar(CP_UTF8, 0, utf8_path.c_str(), -1, nullptr, 0);
    if (n <= 0) return nullptr;
    std::wstring wpath(static_cast<size_t>(n), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8_path.c_str(), -1, wpath.data(), n);
    std::wstring wmode(mode, mode + std::strlen(mode));
    return _wfopen(wpath.c_str(), wmode.c_str());
#else
    return std::fopen(utf8_path.c_str(), mode);
#endif
}
}  // namespace

void FlatIndexIP::save(const std::string& path) const {
    FileGuard fg{open_file(path, "wb")};
    if (!fg.f) throw std::runtime_error("cardvec: could not open '" + path + "' for writing");

    if (std::fwrite(kMagic, 1, 4, fg.f) != 4) throw std::runtime_error("cardvec: write failed");
    std::int64_t dim = dim_, ntotal = ntotal_;
    if (std::fwrite(&dim, sizeof(dim), 1, fg.f) != 1 ||
        std::fwrite(&ntotal, sizeof(ntotal), 1, fg.f) != 1) {
        throw std::runtime_error("cardvec: write failed");
    }
    if (ntotal > 0) {
        std::size_t count = static_cast<std::size_t>(ntotal) * static_cast<std::size_t>(dim_);
        if (std::fwrite(rows(), sizeof(float), count, fg.f) != count) {
            throw std::runtime_error("cardvec: write failed");
        }
    }
}

void FlatIndexIP::materialize() {
    if (!mapped_data_) return;
    data_.assign(mapped_data_, mapped_data_ + static_cast<std::size_t>(ntotal_) * static_cast<std::size_t>(dim_));
    mapped_data_ = nullptr;
    mapping_.reset();
}

namespace {
#ifndef _WIN32
// The file mapped read-only, or null if it can't be (the caller then reads it the ordinary way). The 20-byte header
// keeps the float rows 4-byte aligned, which the dot-product kernels (unaligned loads) don't mind.
std::shared_ptr<const void> map_file(const std::string& path, std::size_t length, const void*& base_out) {
    int fd = ::open(path.c_str(), O_RDONLY);
    if (fd < 0) return nullptr;
    void* base = ::mmap(nullptr, length, PROT_READ, MAP_PRIVATE, fd, 0);
    ::close(fd);
    if (base == MAP_FAILED) return nullptr;
    base_out = base;
    std::shared_ptr<const void> mapping(base, [length](const void* p) { ::munmap(const_cast<void*>(p), length); });
    // Ask the kernel to start reading the whole file in now, on a thread of its own. Without this the first search
    // after a launch faults ~1 GB in from flash one page at a time (0.85 s measured on a phone, against ~0.1 s once the
    // pages are in memory); with it the read overlaps the rest of start-up. It changes no bytes, only when they are read.
    // The thread keeps the mapping alive until it is done, so a short-lived index can't be unmapped under it.
    try {
        std::thread([mapping, base, length] { ::madvise(const_cast<void*>(base), length, MADV_WILLNEED); }).detach();
    } catch (const std::exception&) {
        // no thread available: the pages are simply read on demand, as before
    }
    return mapping;
}
#endif
constexpr std::size_t kHeaderBytes = 4 + 2 * sizeof(std::int64_t);
// Far more than any embedding model produces; a header claiming more is not a real index.
constexpr std::int64_t kMaxDim = 65536;

struct Header {
    std::int64_t dim, ntotal;
};

// Reads and checks the header of the open file `f` (left at the first row): the row count it claims must be exactly
// what the file holds. Checked by division, so no claimed count can wrap around to a size that looks right.
Header read_header(std::FILE* f, const std::string& path) {
    char bytes[kHeaderBytes];
    if (std::fread(bytes, 1, 4, f) != 4 || std::memcmp(bytes, kMagic, 4) != 0) {
        throw std::runtime_error("cardvec: '" + path + "' is not a cardvec index file "
                                 "(it may still be in the old faiss-cpu format — rebuild it "
                                 "with build_scanner_models.py)");
    }
    Header h{0, 0};
    if (std::fread(&h.dim, sizeof(h.dim), 1, f) != 1 || std::fread(&h.ntotal, sizeof(h.ntotal), 1, f) != 1 ||
        h.dim <= 0 || h.dim > kMaxDim || h.ntotal < 0) {
        throw std::runtime_error("cardvec: '" + path + "' has a corrupt header");
    }
    std::error_code ec;
    const std::uintmax_t size = std::filesystem::file_size(std::filesystem::u8path(path), ec);
    const std::uintmax_t row_bytes = static_cast<std::uintmax_t>(h.dim) * sizeof(float);
    if (ec || size < kHeaderBytes || (size - kHeaderBytes) % row_bytes != 0 ||
        (size - kHeaderBytes) / row_bytes != static_cast<std::uintmax_t>(h.ntotal) ||
        size - kHeaderBytes > std::numeric_limits<std::size_t>::max()) {
        throw std::runtime_error("cardvec: '" + path + "' is truncated or its size doesn't match its header");
    }
    return h;
}
}  // namespace

void FlatIndexIP::check_file(const std::string& path) {
    FileGuard fg{open_file(path, "rb")};
    if (!fg.f) throw std::runtime_error("cardvec: could not open '" + path + "' for reading");
    read_header(fg.f, path);
}

FlatIndexIP FlatIndexIP::load(const std::string& path) {
    FileGuard fg{open_file(path, "rb")};
    if (!fg.f) throw std::runtime_error("cardvec: could not open '" + path + "' for reading");

    const Header header = read_header(fg.f, path);
    const std::int64_t dim = header.dim, ntotal = header.ntotal;

    FlatIndexIP index(dim);
    if (ntotal > 0) {
        std::size_t count = static_cast<std::size_t>(ntotal) * static_cast<std::size_t>(dim);
#ifndef _WIN32
        // Map the file instead of reading ~1 GB into memory: nothing is copied at load, and the pages can be
        // dropped again under memory pressure. Same bytes, same rows, so every search gives the same answer.
        {
            const void* base = nullptr;
            if (auto map = map_file(path, kHeaderBytes + count * sizeof(float), base)) {  // the size read_header checked
                index.mapping_ = std::move(map);
                index.mapped_data_ = reinterpret_cast<const float*>(static_cast<const char*>(base) + kHeaderBytes);
                index.ntotal_ = ntotal;
                return index;
            }
        }
#endif
        index.data_.resize(count);
        if (std::fread(index.data_.data(), sizeof(float), count, fg.f) != count) {
            throw std::runtime_error("cardvec: '" + path + "' is truncated");
        }
    }
    index.ntotal_ = ntotal;
    return index;
}

bool FlatIndexIP::all_rows_unit(float tolerance) const {
    const float* base = rows();
    for (std::int64_t i = 0; i < ntotal_; ++i) {
        const float* row = base + i * dim_;
        float norm_sq = detail::dot(row, row, dim_);
        if (norm_sq <= 1e-20f) continue;
        if (std::fabs(std::sqrt(norm_sq) - 1.0f) > tolerance) return false;
    }
    return true;
}

void FlatIndexIP::write_normalized_copy(const std::string& src, const std::string& dst) {
    FileGuard in{open_file(src, "rb")};
    if (!in.f) throw std::runtime_error("cardvec: could not open '" + src + "' for reading");
    const auto [dim, ntotal] = read_header(in.f, src);
    char header[kHeaderBytes];
    std::memcpy(header, kMagic, 4);
    std::memcpy(header + 4, &dim, sizeof(dim));
    std::memcpy(header + 4 + sizeof(dim), &ntotal, sizeof(ntotal));

    const std::string tmp = dst + ".part";
    bool ok = false;
    {
        FileGuard out{open_file(tmp, "wb")};
        if (!out.f) throw std::runtime_error("cardvec: could not open '" + tmp + "' for writing");
        if (std::fwrite(header, 1, kHeaderBytes, out.f) != kHeaderBytes) throw std::runtime_error("cardvec: write failed");
        const std::int64_t chunk_rows = std::max<std::int64_t>(1, (8 << 20) / (dim * static_cast<std::int64_t>(sizeof(float))));  // ~8 MB
        std::vector<float> buf(static_cast<std::size_t>(chunk_rows * dim));
        for (std::int64_t done = 0; done < ntotal;) {
            std::int64_t n = std::min(chunk_rows, ntotal - done);
            std::size_t count = static_cast<std::size_t>(n * dim);
            if (std::fread(buf.data(), sizeof(float), count, in.f) != count) throw std::runtime_error("cardvec: '" + src + "' is truncated");
            normalize_L2(buf.data(), n, dim);
            if (std::fwrite(buf.data(), sizeof(float), count, out.f) != count) throw std::runtime_error("cardvec: write failed");
            done += n;
        }
        ok = true;
    }
    std::remove(dst.c_str());  // Windows' rename() refuses to replace an existing file
    if (!ok || std::rename(tmp.c_str(), dst.c_str()) != 0) {
        std::remove(tmp.c_str());
        throw std::runtime_error("cardvec: could not write '" + dst + "'");
    }
}

void normalize_L2(float* x, std::int64_t n, std::int64_t dim) {
    for (std::int64_t i = 0; i < n; ++i) {
        float* row = x + i * dim;
        float norm_sq = detail::dot(row, row, dim);
        if (norm_sq <= 1e-20f) continue; // leave (near-)zero rows untouched, like faiss
        float inv_norm = 1.0f / std::sqrt(norm_sq);
        for (std::int64_t j = 0; j < dim; ++j) row[j] *= inv_norm;
    }
}

} // namespace cardvec
