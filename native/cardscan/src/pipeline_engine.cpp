#include "cardscan/pipeline_engine.hpp"
#include "cardscan/model_source.hpp"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <future>
#include <set>
#include <sstream>

#include "cardcatalog/catalog.hpp"
#include "cardtext/text.hpp"

namespace cardscan {

using nlohmann::json;

namespace {

// Score (0-100) at which a fuzzy title match is accepted outright, without falling through to the
// art-vector path. Compared against difflib-style ratios, which are stricter than the WRatio this was
// first tuned against, so it was loosened from 88 to 80; it hasn't been re-tuned on real scans. The
// effect of getting it wrong is graceful: too high just sends more scans down the art fallback.
constexpr double kFuzzyMatchThreshold = 80;
// Ratio (0-1) below which a name isn't even a candidate; looser on purpose, it only decides which names
// reach the art fallback's candidate set.
constexpr double kFuzzyCandidateCutoff = 0.55;
constexpr int kVectorTopK = 8;

// Per-stage timing of one scan/detect request, logged as a single line ("timing scan: decode=12ms ..."), so a slow
// phone can be diagnosed from the log (which also goes to logcat on Android). Thread-safe: the art embedding may run
// on its own thread. A null Timings (identify() called directly) costs nothing.
class Timings {
public:
    void add(const char* stage, double ms) {
        std::lock_guard<std::mutex> l(m_);
        for (auto& e : entries_)
            if (e.name == stage) { e.ms += ms; ++e.calls; return; }
        entries_.push_back({stage, ms, 1});
    }
    std::string summary(const char* what, double total_ms) const {
        std::lock_guard<std::mutex> l(m_);
        std::ostringstream o;
        o << "timing " << what << ":";
        for (const auto& e : entries_) {
            o << ' ' << e.name << '=' << static_cast<long>(e.ms + 0.5) << "ms";
            if (e.calls > 1) o << 'x' << e.calls;
        }
        o << " total=" << static_cast<long>(total_ms + 0.5) << "ms";
        return o.str();
    }

private:
    struct Entry { std::string name; double ms; int calls; };
    mutable std::mutex m_;
    std::vector<Entry> entries_;
};
thread_local Timings* t_timings = nullptr;  // the request being timed on this thread

class Stage {
public:
    explicit Stage(const char* name, Timings* t = t_timings) : name_(name), t_(t), start_(std::chrono::steady_clock::now()) {}
    ~Stage() {
        if (t_) t_->add(name_, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start_).count());
    }

private:
    const char* name_;
    Timings* t_;
    std::chrono::steady_clock::time_point start_;
};

constexpr std::array<const char*, 3> kGames = {"mtg", "pokemon", "yugioh"};

// Regions of interest in the 750x1050 warped-card space.
struct GameRois {
    Roi title, art;
};
GameRois rois_for(const std::string& game) {
    if (game == "pokemon") return {{100, 30, 650, 120}, {80, 130, 670, 550}};
    if (game == "yugioh") return {{60, 40, 680, 110}, {120, 210, 630, 580}};
    return {{50, 30, 700, 120}, {75, 120, 675, 580}};  // mtg
}
constexpr Roi kMtgPrimary = {0, 920, 350, 1050};
constexpr Roi kPokemonModern = {0, 940, 300, 1030};
constexpr Roi kPokemonVintage = {500, 940, 730, 1030};
constexpr Roi kYugiohPasscode = {20, 980, 220, 1040};
constexpr Roi kYugiohSetCode = {450, 600, 700, 660};

json bbox_json(const std::optional<std::array<int, 4>>& b) {
    if (!b) return nullptr;
    return {{"x0", (*b)[0]}, {"y0", (*b)[1]}, {"x1", (*b)[2]}, {"y1", (*b)[3]}};
}

json to_api_card(const cardcatalog::Card& c) {
    // Images are served straight from the source API that supplied them (Scryfall / PokemonTCG / YGOPRODeck)
    // rather than from a local copy.
    return {{"id", c.uid}, {"name", c.name}, {"set", c.set_code}, {"rarity", c.rarity}, {"game", c.game}, {"image", c.image_url}};
}

}  // namespace

PipelineEngine::PipelineEngine(std::filesystem::path catalog_path, std::unique_ptr<ModelSource> models, Logger log)
    : catalog_path_(std::move(catalog_path)), models_(std::move(models)), log_(std::move(log)) {
    if (!models_) models_ = std::make_unique<ModelSource>();
    if (!log_) log_ = [](const std::string&) {};
}

PipelineEngine::~PipelineEngine() = default;

class PipelineEngine::ReaderLease {
public:
    ReaderLease(PipelineEngine* owner, std::unique_ptr<cardcatalog::Reader> reader, unsigned generation)
        : owner_(owner), reader_(std::move(reader)), generation_(generation) {}
    ReaderLease(ReaderLease&&) = default;
    ~ReaderLease() {
        if (!reader_) return;
        std::lock_guard<std::mutex> l(owner_->pool_mu_);
        if (generation_ == owner_->pool_generation_ && owner_->reader_pool_.size() < 4) owner_->reader_pool_.push_back(std::move(reader_));
    }
    cardcatalog::Reader& operator*() { return *reader_; }

private:
    PipelineEngine* owner_;
    std::unique_ptr<cardcatalog::Reader> reader_;
    unsigned generation_;
};

PipelineEngine::ReaderLease PipelineEngine::lease_reader() {
    unsigned generation;
    {
        std::lock_guard<std::mutex> l(pool_mu_);
        generation = pool_generation_;
        if (!reader_pool_.empty()) {
            auto r = std::move(reader_pool_.back());
            reader_pool_.pop_back();
            return ReaderLease(this, std::move(r), generation);
        }
    }
    Stage open("sqlite_open");
    return ReaderLease(this, std::make_unique<cardcatalog::Reader>(catalog_path_), generation);  // throws if it can't be opened
}

void PipelineEngine::reload_data() {
    {
        std::lock_guard<std::mutex> l(pool_mu_);
        reader_pool_.clear();
        ++pool_generation_;
    }
    std::lock_guard<std::mutex> lock(mu_);
    index_tried_ = false;
    index_.reset();
    name_cache_.clear();
    ++data_generation_;
    // models that were missing when first asked for may have just been downloaded: ask again (loaded ones stay)
    if (!detector_) detector_tried_ = false;
    if (!corner_) corner_tried_ = false;
    if (!ocr_) ocr_tried_ = false;
    if (!embedder_) embedder_tried_ = false;
}

bool PipelineEngine::is_ready() const { return cardcatalog::exists(catalog_path_); }

// ---------------------------------------------------------------------------
// lazy model loading — each model is attempted once; a failure is logged and the stage is skipped
// ---------------------------------------------------------------------------
LoadedDetector* PipelineEngine::detector() {
    std::lock_guard<std::mutex> lock(mu_);
    if (!detector_tried_) {
        detector_tried_ = true;
        try {
            detector_ = models_->load_detector();
            if (!detector_) log_("no trained card detector (" + std::string(kDetectorModelFile) + "), using contour detection");
        } catch (const std::exception& e) {
            log_(std::string("could not load the card detector (") + e.what() + "); falling back to contour detection");
        }
    }
    return detector_ && detector_->detector ? &*detector_ : nullptr;
}

std::shared_ptr<LoadedCornerDetector> PipelineEngine::corner_detector() {
    std::lock_guard<std::mutex> lock(mu_);
    if (!corner_tried_) {
        corner_tried_ = true;
        try {
            if (auto loaded = models_->load_corner_detector()) corner_ = std::make_shared<LoadedCornerDetector>(std::move(*loaded));
            if (!corner_) log_("corner model (" + std::string(kCornerModelFile) + ") not downloaded or not supported by this build, using card detection");
        } catch (const std::exception& e) {
            log_(std::string("could not load the corner model (") + e.what() + "); using card detection");
        }
    }
    return corner_ && corner_->detector ? corner_ : nullptr;
}

void PipelineEngine::set_detection_mode(const std::string& mode) { corner_mode_ = (mode == "corner"); }

void PipelineEngine::reload_detection_model() {
    std::lock_guard<std::mutex> lock(mu_);
    corner_.reset();  // the file may have been replaced: load it again on next use
    corner_tried_ = false;
}

Ocr* PipelineEngine::ocr() {
    std::lock_guard<std::mutex> lock(mu_);
    if (!ocr_tried_) {
        ocr_tried_ = true;
        try {
            ocr_ = models_->load_ocr();
            if (!ocr_) log_(std::string("OCR models (") + kOcrDetModelFile + ", " + kOcrRecModelFile + ", " + kOcrDictFile + ") missing or not supported by this build, skipping text recognition");
        } catch (const std::exception& e) {
            log_(std::string("could not load the OCR pipeline (") + e.what() + ")");
        }
    }
    return ocr_.get();
}

Embedder* PipelineEngine::embedder() {
    std::lock_guard<std::mutex> lock(mu_);
    if (!embedder_tried_) {
        embedder_tried_ = true;
        try {
            embedder_ = models_->load_embedder();
            if (!embedder_) log_(std::string("art embedder model ") + kEmbedderModelFile + " missing or not supported by this build, skipping art matching");
        } catch (const std::exception& e) {
            log_(std::string("could not load the art embedder (") + e.what() + ")");
        }
    }
    return embedder_.get();
}

std::shared_ptr<VectorIndex> PipelineEngine::index() {
    std::lock_guard<std::mutex> lock(mu_);
    if (!index_tried_) {
        index_tried_ = true;
        try {
            index_ = models_->load_index();
        } catch (const std::exception& e) {
            log_(std::string("could not load the vector index (") + e.what() + ")");
        }
    }
    return index_;
}

void PipelineEngine::warm_up() {
    if (!is_ready()) return;
    const auto start = std::chrono::steady_clock::now();
    Timings timings;
    // Runs on a background thread, where anything thrown ends the process: a corrupt catalog is logged instead, and the
    // app comes up (to say so, and to download a newer one).
    try {
        struct Timed {
            explicit Timed(Timings* t) { t_timings = t; }
            ~Timed() { t_timings = nullptr; }
        } timed(&timings);
        {
            Stage s("detector");
            detector();
        }
        if (corner_mode_) {
            Stage s("corner_detector");
            corner_detector();
        }
        {
            Stage s("ocr");
            ocr();
        }
        {
            Stage s("index");
            index();
        }
        {
            Stage s("embedder");
            embedder();
        }
        // the name tables too (built once and kept in a file after that), so the first scan doesn't pay for them
        {
            Stage s("names");
            for (const auto& game : kGames) names_for(game);
        }
    } catch (const std::exception& e) {
        log_(std::string("warm up failed (") + e.what() + ")");
        return;
    }
    log_(timings.summary("warm_up", std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count()));
    // diagnostics: how SQLite runs the printings lookup that every scan makes (it costs ~80 ms on a phone, which an
    // indexed lookup shouldn't)
    try {
        auto lease = lease_reader();
        log_("printings query plan: " + (*lease).printings_plan("mtg", "Aerial Maneuver"));
    } catch (const std::exception&) {
    }
}

// ---------------------------------------------------------------------------
// names for fuzzy matching: {normalized name -> uid}, keyed by *name* not printing, so a heavily
// reprinted card contributes one entry instead of dozens (which cuts what the fuzzy scan walks several-fold on
// MTG). Whichever uid comes back only resolves a name; best-printing-by-art then picks the actual printing.
// ---------------------------------------------------------------------------
namespace {

// The name table is the same for as long as the catalog file is, so it is kept in a small file next to it
// ("name-table-<game>.bin") instead of being rebuilt from every row of the catalog on each launch. The file records
// the catalog's size and modification time; anything missing, stale, corrupt or from another version is ignored and
// rebuilt, never an error.
constexpr char kNameCacheMagic[8] = {'B', 'N', 'T', 'B', 'L', '0', '0', '2'};  // 002: double-faced cards also list each face's own name

std::filesystem::path name_cache_path(const std::filesystem::path& catalog, const std::string& game) {
    return catalog.parent_path() / ("name-table-" + game + ".bin");
}

bool catalog_stamp(const std::filesystem::path& catalog, std::uint64_t& size, std::int64_t& mtime) {
    std::error_code ec;
    size = static_cast<std::uint64_t>(std::filesystem::file_size(catalog, ec));
    if (ec) return false;
    auto t = std::filesystem::last_write_time(catalog, ec);
    if (ec) return false;
    mtime = static_cast<std::int64_t>(t.time_since_epoch().count());
    return true;
}

template <class T>
void put(std::ostream& o, T v) { o.write(reinterpret_cast<const char*>(&v), sizeof(v)); }
template <class T>
bool get(std::istream& i, T& v) { return static_cast<bool>(i.read(reinterpret_cast<char*>(&v), sizeof(v))); }
void put_str(std::ostream& o, const std::string& s) { put<std::uint32_t>(o, static_cast<std::uint32_t>(s.size())); o.write(s.data(), static_cast<std::streamsize>(s.size())); }
bool get_str(std::istream& i, std::string& s) {
    std::uint32_t n = 0;
    if (!get(i, n) || n > (1u << 20)) return false;
    s.resize(n);
    return n == 0 || static_cast<bool>(i.read(&s[0], n));
}

}  // namespace

std::shared_ptr<const PipelineEngine::NameTable> PipelineEngine::names_for(const std::string& game) {
    unsigned generation;
    {
        std::lock_guard<std::mutex> lock(mu_);
        auto it = name_cache_.find(game);
        if (it != name_cache_.end()) return it->second;
        generation = data_generation_;
    }
    auto table = std::make_shared<NameTable>();
    if (is_ready()) {
        std::uint64_t size = 0;
        std::int64_t mtime = 0;
        const bool stamped = catalog_stamp(catalog_path_, size, mtime);
        const auto cache_file = name_cache_path(catalog_path_, game);
        bool loaded = false;
        if (stamped) {
            Stage load("names_cache_load");
            try {
                std::ifstream in(cache_file, std::ios::binary);
                char magic[8];
                std::uint64_t file_size = 0, count = 0;
                std::int64_t file_mtime = 0;
                if (in && in.read(magic, 8) && std::equal(magic, magic + 8, kNameCacheMagic) && get(in, file_size) && get(in, file_mtime) &&
                    get(in, count) && file_size == size && file_mtime == mtime && count < (1ull << 26)) {
                    NameTable t;
                    t.keys.reserve(static_cast<size_t>(count));
                    bool ok = true;
                    for (std::uint64_t i = 0; i < count && ok; ++i) {
                        std::string key, uid;
                        ok = get_str(in, key) && get_str(in, uid);
                        if (ok) {
                            t.uid_by_key[key] = std::move(uid);
                            t.keys.push_back(std::move(key));
                        }
                    }
                    char end[4];
                    if (ok && in.read(end, 4) && std::equal(end, end + 4, "END!") && t.uid_by_key.size() == t.keys.size()) {
                        *table = std::move(t);
                        loaded = true;
                    }
                }
            } catch (const std::exception&) {
                loaded = false;
            }
        }
        if (!loaded) {
            *table = NameTable{};
            {
                Stage build("names_build");
                // a connection of its own, opened after the stamp above was taken: a pooled one may still be reading a
                // catalog that has since been replaced, and its names would be saved under the new file's stamp
                cardcatalog::Reader fresh(catalog_path_);
                const auto names = fresh.unique_names(game);
                for (const auto& [name, uid] : names) {
                    if (name.empty()) continue;
                    std::string key = cardtext::normalize_title(name);
                    if (!table->uid_by_key.count(key)) table->keys.push_back(key);
                    table->uid_by_key[key] = uid;  // a later name normalizing to the same key wins
                }
                // A double-faced card is named "Front // Back", but only one face is in view when it is scanned, and its
                // title is just that face's name. Each face's own name points at the same card (a real card with that
                // exact name keeps it).
                for (const auto& [name, uid] : names) {
                    size_t from = 0, at;
                    if (name.find(" // ") == std::string::npos) continue;
                    while (true) {
                        at = name.find(" // ", from);
                        std::string face = name.substr(from, at == std::string::npos ? std::string::npos : at - from);
                        std::string key = cardtext::normalize_title(face);
                        if (!key.empty() && !table->uid_by_key.count(key)) {
                            table->keys.push_back(key);
                            table->uid_by_key[key] = uid;
                        }
                        if (at == std::string::npos) break;
                        from = at + 4;
                    }
                }
            }
            if (stamped) {  // best effort: a failure to write only means the next launch builds it again
                try {
                    auto tmp = cache_file;
                    tmp += ".tmp";
                    {
                        std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
                        out.write(kNameCacheMagic, 8);
                        put<std::uint64_t>(out, size);
                        put<std::int64_t>(out, mtime);
                        put<std::uint64_t>(out, table->keys.size());
                        for (const auto& key : table->keys) {
                            put_str(out, key);
                            put_str(out, table->uid_by_key.at(key));
                        }
                        out.write("END!", 4);
                        if (!out) throw std::runtime_error("write failed");
                    }
                    std::error_code ec;
                    std::filesystem::rename(tmp, cache_file, ec);
                    if (ec) std::filesystem::remove(tmp, ec);
                } catch (const std::exception&) {
                }
            }
        }
    }
    table->prepared = cardtext::prepare_close_match_candidates(table->keys);  // decoded once here, not on every scan
    std::lock_guard<std::mutex> lock(mu_);
    if (generation != data_generation_) return table;  // the data was reloaded meanwhile: good for this request only
    return name_cache_.emplace(game, table).first->second;
}

std::string PipelineEngine::ocr_text(const Image& image) {
    if (image.empty()) return "";
    Ocr* o = ocr();
    if (!o) return "";
    Stage stage("ocr");
    std::string out;
    for (const auto& line : o->recognize(image)) {
        if (line.empty()) continue;
        if (!out.empty()) out += ' ';
        out += line;
    }
    if (t_timings) o->report_timing([](const char* name, double v) { t_timings->add(name, v); });
    return out;
}

// ---------------------------------------------------------------------------
// detection
// ---------------------------------------------------------------------------
struct PipelineEngine::DetectResult {
    std::optional<std::array<int, 4>> bbox;
    std::string game;
    std::optional<Quad> quad;  // the corner model's outline of the card; empty with the box detector (the contour search finds it)
};

static PipelineEngine::DetectResult detect_and_classify(LoadedDetector* det, const Image& frame) {
    using DetectResult = PipelineEngine::DetectResult;
    if (!det) return {};  // no trained detector: the caller uses the whole frame
    Stage stage("detector");
    auto detections = det->detector->detect(frame);
    if (detections.empty()) return {};
    const Detection* best = &detections[0];
    for (const auto& d : detections)
        if (d.score > best->score) best = &d;  // first of equal scores wins
    DetectResult r;
    r.bbox = std::array<int, 4>{static_cast<int>(best->x0), static_cast<int>(best->y0), static_cast<int>(best->x1), static_cast<int>(best->y1)};
    auto it = det->class_names.find(best->class_id);
    if (it != det->class_names.end() && cardcatalog::is_game(it->second)) r.game = it->second;
    return r;
}

PipelineEngine::DetectResult PipelineEngine::detect_frame(const Image& frame) {
    if (corner_mode_) {
        if (auto cd = corner_detector()) {
            Stage stage("corners");
            auto found = cd->detector->detect(frame);
            const CornerDetection* best = nullptr;
            for (const auto& c : found)
                if (quad_is_plausible(c.corners, frame.width, frame.height) && (!best || c.score > best->score)) best = &c;
            if (best) {
                DetectResult r;
                r.quad = best->corners;
                float min_x = best->corners[0].x, max_x = min_x, min_y = best->corners[0].y, max_y = min_y;
                for (const auto& p : best->corners) {
                    min_x = std::min(min_x, p.x), max_x = std::max(max_x, p.x);
                    min_y = std::min(min_y, p.y), max_y = std::max(max_y, p.y);
                }
                r.bbox = std::array<int, 4>{std::clamp(static_cast<int>(min_x), 0, frame.width - 1), std::clamp(static_cast<int>(min_y), 0, frame.height - 1),
                                            std::clamp(static_cast<int>(max_x), 0, frame.width - 1), std::clamp(static_cast<int>(max_y), 0, frame.height - 1)};
                auto it = cd->class_names.find(best->class_id);
                if (it != cd->class_names.end() && cardcatalog::is_game(it->second)) r.game = it->second;
                return r;
            }
        }
    }
    return detect_and_classify(detector(), frame);  // card detection (also what "corner" falls back to)
}

json PipelineEngine::detect_bbox_only(const Image& frame) {
    DetectResult d = detect_frame(frame);
    json quad = nullptr;
    if (d.quad) {
        quad = json::array();
        for (const auto& p : *d.quad) quad.push_back({{"x", p.x}, {"y", p.y}});
    } else if (!d.bbox) {
        Stage stage("contours");
        if (auto q = find_card_quad(frame)) {
            quad = json::array();
            float min_x = (*q)[0].x, max_x = min_x, min_y = (*q)[0].y, max_y = min_y;
            for (const auto& p : *q) {
                quad.push_back({{"x", p.x}, {"y", p.y}});
                min_x = std::min(min_x, p.x), max_x = std::max(max_x, p.x);
                min_y = std::min(min_y, p.y), max_y = std::max(max_y, p.y);
            }
            d.bbox = std::array<int, 4>{static_cast<int>(min_x), static_cast<int>(min_y), static_cast<int>(max_x), static_cast<int>(max_y)};
        }
    }
    return {{"bbox", bbox_json(d.bbox)},
            {"quad", quad},
            {"image_width", frame.width},
            {"image_height", frame.height},
            {"game", d.game.empty() ? json(nullptr) : json(d.game)}};
}

// ---------------------------------------------------------------------------
// fuzzy title matching
// ---------------------------------------------------------------------------
std::vector<PipelineEngine::Candidate> PipelineEngine::title_candidates(const std::string& game, const Image& warped, size_t limit) {
    std::string text = cardtext::normalize_title(ocr_text(crop(warped, rois_for(game).title)));
    if (text.empty()) return {};
    auto names = names_for(game);
    if (names->keys.empty()) return {};
    std::vector<Candidate> out;
    Stage stage("fuzzy");
    cardtext::CloseMatchStats stats;
    for (const auto& name : cardtext::get_close_matches(text, names->keys, names->prepared, limit, kFuzzyCandidateCutoff, &stats))
        out.push_back({game, name, names->uid_by_key.at(name), cardtext::sequence_ratio(text, name) * 100.0});
    if (t_timings) {  // diagnostics: the "ms" of fuzzy_names / fuzzy_survivors are counts, fuzzy_ratio is time in ratio()
        t_timings->add("fuzzy_names", static_cast<double>(stats.candidates));
        t_timings->add("fuzzy_survivors", static_cast<double>(stats.passed_bounds));
        t_timings->add("fuzzy_ratio", stats.ratio_ms);
    }
    return out;
}

// ---------------------------------------------------------------------------
// art embedding / vector search
// ---------------------------------------------------------------------------
std::optional<std::vector<float>> PipelineEngine::embed_art(const Image& warped, const std::string& game) {
    Image art = crop(warped, rois_for(game).art);
    if (art.empty()) return std::nullopt;
    Embedder* e = embedder();
    if (!e) return std::nullopt;
    std::vector<float> v;
    {
        Stage stage("embed");
        v = e->embed(art);
    }
    double norm = 0;
    for (float x : v) norm += static_cast<double>(x) * x;
    norm = std::sqrt(norm);
    if (norm > 1e-12)  // L2-normalize, leaving a (near-)zero vector alone, like faiss
        for (float& x : v) x = static_cast<float>(x / norm);
    return v;
}

namespace {

// Minimum cosine similarity for the art-only fallback to name a card. Deliberately low (conservative): it only has
// to separate "some card's art" from "no card at all"; it is not tuned against real photos.
constexpr float kMinArtScore = 0.35f;

// Printings whose art scores differ by less than this are the same artwork (reprints); the printing the OCR read
// from the card then wins instead of whichever reprint happens to come first.
constexpr double kPrintingTie = 1e-3;
// Printings of one card often share their artwork, so their art scores differ by a hair (different frames, scan quality)
// and the art alone can't say which one is in the frame. Within this much of the best score, the printing whose
// collector number was read off the card wins. Measured on a real Theros card (2/249): the art scores of its printings
// were THS 0.844, C20 0.851, DDL 0.855 -- a spread of 0.011, so 0.03 covers reprints with margin, while genuinely
// different artworks are far further apart.
constexpr double kCollectorMargin = 0.03;

// Top vector hit within the allowed game / candidate-name set.
std::optional<cardcatalog::Card> art_lookup(cardcatalog::Reader& reader, VectorIndex* index,
                                            const std::function<std::optional<std::vector<float>>(const std::string&)>& embed,
                                            const std::vector<std::string>& candidate_games,
                                            const std::set<std::string>* candidate_names) {
    if (!index || index->ntotal() == 0) return std::nullopt;
    for (const auto& game : candidate_games) {
        auto vec = embed(game);
        // An index built for another model would be searched past the end of the query vector.
        if (!vec || static_cast<std::int64_t>(vec->size()) != index->dim()) continue;
        std::vector<float> scores(kVectorTopK);
        std::vector<std::int64_t> labels(kVectorTopK);
        {
            Stage stage("index_search");
            index->search(vec->data(), kVectorTopK, scores.data(), labels.data());
        }
        for (int i = 0; i < kVectorTopK; ++i) {
            if (labels[i] < 0) continue;
            // Art alone never names a card unless it is at least a plausible look-alike: a blank wall, table or hand
            // scores far below this against every card, so it can no longer produce a (random) match.
            if (scores[i] < kMinArtScore) break;
            auto card = reader.by_vector_idx(labels[i], game);
            if (!card) continue;
            // Filter by *name*, not uid: the index holds one row per printing, while the fuzzy candidates are
            // per unique name, so comparing uids would reject every printing but the representative one and
            // silently turn this fallback into a no-op for most cards.
            if (candidate_names && !candidate_names->count(cardtext::normalize_title(card->name))) continue;
            return card;
        }
    }
    return std::nullopt;
}

// "02" and "2" are the same collector number.
bool same_collector_number(const std::string& a, const std::string& b) {
    auto strip = [](const std::string& s) {
        size_t i = 0;
        while (i + 1 < s.size() && s[i] == '0') ++i;
        return s.substr(i);
    };
    return strip(a) == strip(b);
}

// Given a name we're confident about, use the art crop to pick which *printing* it is: art is far more
// reliable than the tiny, easily-misread set-code/collector-number text. Returns nullopt if art-based
// verification wasn't possible; callers keep what they already had.
std::optional<cardcatalog::Card> best_printing_by_art(cardcatalog::Reader& reader, VectorIndex* index,
                                                      const std::function<std::optional<std::vector<float>>(const std::string&)>& embed,
                                                      const std::string& game, const std::string& name, bool embedder_ready,
                                                      const std::string& preferred_uid = "",
                                                      const std::string& collector_hint = "") {
    if (!index || index->ntotal() == 0) return std::nullopt;
    Stage stage("printings");
    std::vector<cardcatalog::Printing> printings;
    {
        Stage sql("printings_sql");
        printings = reader.printings(game, name);
    }
    if (printings.empty()) return std::nullopt;
    // One printing: there is nothing for the art to choose between, so it is the answer -- the same row the loop below
    // would pick (it only runs when the embedder can produce a vector, which `embedder_ready` says), without the
    // ~0.2 s of embedding it would need to find that out.
    // (A double-faced card's front and back rows are one card.)
    bool one_card = true;
    for (const auto& p : printings) one_card = one_card && cardcatalog::front_face_uid(p.uid) == cardcatalog::front_face_uid(printings[0].uid);
    if (one_card && embedder_ready) {
        Stage uid("printings_uid");
        return reader.by_uid(cardcatalog::front_face_uid(printings[0].uid));
    }
    std::optional<std::vector<float>> query;
    {
        Stage wait("printings_embed");  // normally ~0: the art embedding was started alongside the OCR
        query = embed(game);
    }
    if (!query || static_cast<std::int64_t>(query->size()) != index->dim()) return std::nullopt;

    const cardcatalog::Printing* best = nullptr;
    double best_score = -1.0;
    double preferred_score = -2.0;
    const cardcatalog::Printing* preferred = nullptr;
    {
        Stage recon("printings_recon");
        for (const auto& p : printings) {
            std::vector<float> v = index->reconstruct(p.vector_idx);  // L2-normalized at build time
            double score = 0;
            for (size_t i = 0; i < v.size() && i < query->size(); ++i) score += static_cast<double>((*query)[i]) * v[i];
            if (score > best_score) {
                best = &p;
                best_score = score;
            }
            // the printing the OCR read, on whichever face is showing (the scan may be of the back)
            if (!preferred_uid.empty() && cardcatalog::front_face_uid(p.uid) == preferred_uid && score > preferred_score) {
                preferred = &p;
                preferred_score = score;
            }
        }
    }
    if (!best) return std::nullopt;
    if (preferred && best_score - preferred_score < kPrintingTie) best = preferred;
    if (!preferred && !collector_hint.empty()) {
        // no set code was read, but a collector number was: among the printings the art can't tell apart from the best,
        // take the one with that number (highest art score first)
        const cardcatalog::Printing* pick = nullptr;
        double pick_score = -2.0;
        for (const auto& p : printings) {
            std::vector<float> v = index->reconstruct(p.vector_idx);
            double score = 0;
            for (size_t i = 0; i < v.size() && i < query->size(); ++i) score += static_cast<double>((*query)[i]) * v[i];
            if (best_score - score < kCollectorMargin && same_collector_number(p.collector_number, collector_hint) && score > pick_score) {
                pick = &p;
                pick_score = score;
            }
        }
        if (pick) best = pick;
    }
    Stage uid("printings_uid");
    return reader.by_uid(cardcatalog::front_face_uid(best->uid));  // a back-face row stands for its front row
}

}  // namespace

// ---------------------------------------------------------------------------
// identify
// ---------------------------------------------------------------------------
PipelineEngine::Identified PipelineEngine::identify(const Image& frame, const std::string& game_hint) {
    if (!is_ready()) return {};
    std::optional<ReaderLease> lease;
    try {
        lease.emplace(lease_reader());
    } catch (const std::exception& e) {
        log_(std::string("could not open the catalog (") + e.what() + ")");
        return {};
    }
    cardcatalog::Reader& reader = **lease;
    // Taken on first use and held to the end of the request: reload_data() may drop the engine's copy at any moment.
    std::shared_ptr<VectorIndex> index_held;
    auto vectors = [&]() -> VectorIndex* {
        if (!index_held) index_held = index();
        return index_held.get();
    };

    DetectResult det = detect_frame(frame);
    Image warped;
    bool card_seen = det.bbox.has_value();
    {
        Stage stage("warp");
        if (det.quad) {
            warped = warp_quad(frame, *det.quad);  // the corner model already outlined the card
        } else {
            if (!card_seen) card_seen = find_card_quad(frame).has_value();
            warped = warp_perspective(frame);
        }
    }

    std::vector<std::string> games_to_try;
    if (!det.game.empty()) games_to_try = {det.game};
    else if (cardcatalog::is_game(game_hint)) games_to_try = {game_hint};
    else games_to_try.assign(kGames.begin(), kGames.end());

    std::optional<json> result;
    std::string ocr_collector;  // the collector number read off the card (mtg), if any
    std::string matched_game, matched_name;  // set once a (game, name) is resolved, to verify against art
    std::string identified_uid;  // set only when the set code and number were actually read off the card (exact path)
    auto accept = [&](const cardcatalog::Card& c) {
        result = to_api_card(c);
        matched_game = c.game;
        matched_name = c.name;
    };

    // The art embedding is only needed to tell printings of one name apart (or as the last-resort art search), so it is
    // computed when something asks for it and then kept for the rest of the scan. It used to be started speculatively
    // alongside the OCR; on the phone that bought nothing (OCR and the embedder fill the same fast cores, so the scan took
    // as long either way) and it was wasted work for every card that has only one printing.
    using Embedding = std::optional<std::vector<float>>;
    std::map<std::string, Embedding> embedded;
    auto embed = [&](const std::string& game) -> Embedding {
        auto it = embedded.find(game);
        if (it != embedded.end()) return it->second;
        return embedded.emplace(game, embed_art(warped, game)).first->second;
    };

    // --- exact-identifier OCR path, per game
    for (const auto& game : games_to_try) {
        std::optional<cardcatalog::Card> card;
        if (game == "mtg") {
            const std::string primary_text = ocr_text(crop(warped, kMtgPrimary));
            ocr_collector = cardtext::parse_collector_number(primary_text);  // old frames: "2/249", no set code
            if (auto m = cardtext::parse_mtg_primary(primary_text)) card = reader.lookup("mtg", m->set_code, m->collector_number);
        } else if (game == "pokemon") {
            if (auto m = cardtext::parse_pokemon_modern(ocr_text(crop(warped, kPokemonModern))))
                card = reader.lookup("pokemon", m->set_code, m->collector_number);
            if (!card)
                if (auto number = cardtext::parse_pokemon_vintage(ocr_text(crop(warped, kPokemonVintage))))
                    card = reader.lookup("pokemon", "", *number);
        } else if (game == "yugioh") {
            auto passcode = cardtext::parse_yugioh_passcode(ocr_text(crop(warped, kYugiohPasscode)));
            auto set_code = cardtext::parse_yugioh_set_code(ocr_text(crop(warped, kYugiohSetCode)));
            if (passcode && set_code) card = reader.lookup("yugioh", *set_code, "", *passcode);
            if (!card && passcode) card = reader.lookup("yugioh", "", "", *passcode);
        }
        if (card) {
            accept(*card);
            identified_uid = card->uid;
            break;
        }
    }

    // --- fuzzy title-OCR fallback, then the art-vector fallback
    if (!result) {
        std::vector<Candidate> all;
        for (const auto& game : games_to_try)
            for (auto& c : title_candidates(game, warped)) all.push_back(std::move(c));
        std::stable_sort(all.begin(), all.end(), [](const Candidate& a, const Candidate& b) { return a.score > b.score; });

        if (!all.empty() && all[0].score >= kFuzzyMatchThreshold) {
            if (auto row = reader.by_uid(all[0].uid)) accept(*row);
        }

        // art-vector fallback, restricted to the fuzzy-matched candidates (only reached when the name is
        // still unknown: no primary-parser hit and no confident fuzzy title match)
        // ...but never on a frame with no card in it and no readable text at all (blank wall, table, hand)
        if (!result && (card_seen || !all.empty())) {
            std::set<std::string> candidate_names;
            std::vector<std::string> candidate_games;
            for (const auto& c : all) {
                // the table key may be one face of a double-faced card; the art search compares full card names
                auto row = reader.by_uid(c.uid);
                candidate_names.insert(row ? cardtext::normalize_title(row->name) : c.name);
                if (std::find(candidate_games.begin(), candidate_games.end(), c.game) == candidate_games.end()) candidate_games.push_back(c.game);
            }
            if (candidate_games.empty()) candidate_games = games_to_try;
            if (auto card = art_lookup(reader, vectors(), embed, candidate_games, candidate_names.empty() ? nullptr : &candidate_names))
                accept(*card);
        }
    }

    // --- art-based printing verification: whenever a name was resolved (by either path), double-check
    // which printing it is against every known printing of that name. OCR of the set-code/collector-number
    // text is small and easy to misread, and a misread can still land on a real (wrong) row.
    if (!matched_name.empty()) {
        if (auto art_row = best_printing_by_art(reader, vectors(), embed, matched_game, matched_name, embedder() != nullptr, identified_uid, ocr_collector)) result = to_api_card(*art_row);
    }

    // the detector's box, in the original frame's pixel space, attached whether or not a card matched, so a
    // failed scan can still show where the detector looked
    json bbox_info = {{"bbox", bbox_json(det.bbox)}, {"image_width", frame.width}, {"image_height", frame.height}};
    if (result) result->update(bbox_info);
    return {result, bbox_info};
}

namespace {
// Times one request (scan or detect) and logs the stage breakdown when it ends.
class RequestTimer {
public:
    RequestTimer(const char* what, const PipelineEngine::Logger& log) : what_(what), log_(log), start_(std::chrono::steady_clock::now()) { t_timings = &timings_; }
    ~RequestTimer() {
        t_timings = nullptr;
        log_(timings_.summary(what_, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start_).count()));
    }

private:
    const char* what_;
    const PipelineEngine::Logger& log_;
    Timings timings_;
    std::chrono::steady_clock::time_point start_;
};
}  // namespace

// ---------------------------------------------------------------------------
// Engine interface
// ---------------------------------------------------------------------------
json PipelineEngine::search(const std::string& game, const std::string& query, int limit, int offset) {
    if (!is_ready()) return json::array();
    try {
        auto lease = lease_reader();
        cardcatalog::Reader& reader = *lease;
        json out = json::array();
        for (const auto& c : reader.search(game, query, limit, offset)) out.push_back(to_api_card(c));
        return out;
    } catch (const std::exception& e) {
        log_(std::string("search failed (") + e.what() + ")");
        return json::array();
    }
}

std::string PipelineEngine::back_image(const std::string& uid) {
    if (!is_ready() || uid.empty()) return "";
    try {
        auto lease = lease_reader();
        return (*lease).back_face_image(uid).value_or("");
    } catch (const std::exception& e) {
        log_(std::string("back image lookup failed (") + e.what() + ")");
        return "";
    }
}

Result PipelineEngine::detect(const std::string& image_bytes) {
    RequestTimer timer("detect", log_);
    std::optional<Image> img;
    {
        Stage stage("decode");
        img = decode_image(image_bytes);
    }
    if (!img) return {400, {{"error", "Could not read that image"}}};
    return {200, detect_bbox_only(*img)};
}

Result PipelineEngine::scan(const std::string& image_bytes, const std::string& game_hint, double min_blur_score) {
    RequestTimer timer("scan", log_);
    std::optional<Image> img;
    {
        Stage stage("decode");
        img = decode_image(image_bytes);
    }
    if (!img) return {400, {{"error", "Could not read that image"}}};

    double blur;
    {
        Stage stage("blur");
        blur = blur_score(*img);
    }
    if (blur < min_blur_score)
        return {400, {{"error", "Image is too blurry — hold the camera steady and make sure the card is in focus"}}};

    if (!is_ready())
        return {503, {{"error", "The card catalog hasn't been built yet — run the catalog builder (cardcatalog) first."}}};

    Identified id = identify(*img, game_hint);
    if (!id.card && !ocr() && !embedder())
        return {503, {{"error", "The scanner models aren't installed yet. They download with the card catalog: open the app on Wi-Fi and wait for setup to finish."}}};
    if (!id.card) {
        json resp = {{"error", "Couldn't confidently identify that card — try a clearer, well-lit photo"}};
        if (id.bbox_info) resp.update(*id.bbox_info);
        return {404, resp};
    }
    return {200, *id.card};
}

}  // namespace cardscan
