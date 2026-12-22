#include "cardscan/model_source.hpp"

#include "cardvec/flat_index.hpp"

#include <fstream>
#include <sstream>

namespace cardscan {

namespace {

class CardvecIndex : public VectorIndex {
public:
    explicit CardvecIndex(cardvec::FlatIndexIP index) : index_(std::move(index)) {}
    std::int64_t ntotal() const override { return index_.ntotal(); }
    std::int64_t dim() const override { return index_.dim(); }
    void search(const float* query, std::int64_t k, float* scores, std::int64_t* labels) const override {
        index_.search(query, 1, k, scores, labels);
    }
    std::vector<float> reconstruct(std::int64_t label) const override {
        std::vector<float> out(static_cast<size_t>(index_.dim()));
        index_.reconstruct(label, out.data());
        return out;
    }

private:
    cardvec::FlatIndexIP index_;
};

}  // namespace

namespace {
// "size mtime" of the downloaded index, so a later launch can tell whether it is still the file that was checked.
std::string stamp_of(const std::filesystem::path& path) {
    std::error_code ec;
    auto size = std::filesystem::file_size(path, ec);
    if (ec) return "";
    auto mtime = std::filesystem::last_write_time(path, ec);
    if (ec) return "";
    std::ostringstream o;
    o << size << ' ' << static_cast<long long>(mtime.time_since_epoch().count());
    return o.str();
}
}  // namespace

// The published index (card-vectors.cvi) is only ever read. The first time it is loaded on a device its rows are
// checked once: if they are all unit length it is used as it is; if not, a normalized copy is written next to it
// (card-vectors.normalized.cvi) and that is used instead. "card-vectors.check" remembers the outcome for that exact
// file (size and time), so later launches skip the check, and a catalog that is replaced (the weekly update) is
// checked again. Any trouble with the extra files just means the original is used.
std::unique_ptr<VectorIndex> load_cardvec_index(const std::filesystem::path& path) {
    std::error_code ec;
    if (!std::filesystem::exists(path, ec)) return nullptr;
    const auto normalized = path.parent_path() / "card-vectors.normalized.cvi";
    const auto check = path.parent_path() / "card-vectors.check";
    const std::string stamp = stamp_of(path);

    std::string saved_stamp, state;
    if (!stamp.empty()) {
        std::ifstream in(check);
        std::getline(in, saved_stamp);
        std::getline(in, state);
    }
    if (!stamp.empty() && saved_stamp == stamp) {
        if (state == "unit") return std::make_unique<CardvecIndex>(cardvec::FlatIndexIP::load(path.u8string()));
        if (state == "normalized" && std::filesystem::exists(normalized, ec)) {
            try {
                return std::make_unique<CardvecIndex>(cardvec::FlatIndexIP::load(normalized.u8string()));
            } catch (const std::exception&) {  // damaged copy: fall through and make it again
            }
        }
    }

    auto original = cardvec::FlatIndexIP::load(path.u8string());
    std::string outcome = "unit";
    if (!original.all_rows_unit()) {
        try {
            cardvec::FlatIndexIP::write_normalized_copy(path.u8string(), normalized.u8string());
            auto copy = cardvec::FlatIndexIP::load(normalized.u8string());
            outcome = "normalized";
            if (!stamp.empty()) {
                std::ofstream(check, std::ios::trunc) << stamp << '\n' << outcome << '\n';
            }
            return std::make_unique<CardvecIndex>(std::move(copy));
        } catch (const std::exception&) {
            return std::make_unique<CardvecIndex>(std::move(original));  // could not write the copy: use the file as published
        }
    }
    std::filesystem::remove(normalized, ec);  // a copy left over from an earlier file is not needed
    if (!stamp.empty()) std::ofstream(check, std::ios::trunc) << stamp << '\n' << outcome << '\n';
    return std::make_unique<CardvecIndex>(std::move(original));
}

}  // namespace cardscan
