// The recognition pipeline (the port of scanner.py's identify/search/detect), as an Engine:
//
//   frame -> detect card + guess game (YOLO, or contour fallback)
//         -> perspective-warp to 750x1050
//         -> per-game OCR of the region(s) carrying an exact identifier (set + collector #, or YGO passcode)
//         -> exact SQLite lookup
//         -> [fallback] title OCR + fuzzy name matching
//         -> [fallback] art-crop embedding + vector similarity, restricted to the fuzzy-matched names
//         -> art-based printing verification whenever a name was resolved
//
// Everything degrades gracefully: with no catalog identify() returns nothing, with no models the stages
// that need them are skipped.
#pragma once

#include "cardtext/text.hpp"
#include <atomic>
#include <filesystem>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

#include "cardscan/backends.hpp"
#include "cardscan/engine.hpp"

namespace cardcatalog {
class Reader;
}

namespace cardscan {

class PipelineEngine : public Engine {
public:
    using Logger = std::function<void(const std::string&)>;

    PipelineEngine(std::filesystem::path catalog_path, std::unique_ptr<ModelSource> models, Logger log = {});
    ~PipelineEngine() override;

    // Engine
    nlohmann::json search(const std::string& game, const std::string& query, int limit = 30, int offset = 0) override;
    Result detect(const std::string& image_bytes) override;
    Result scan(const std::string& image_bytes, const std::string& game_hint, double min_blur_score) override;
    std::string back_image(const std::string& uid) override;
    void warm_up() override;
    void set_detection_mode(const std::string& mode) override;
    void reload_detection_model() override;

    // Forgets what was loaded (or failed to load) so the next request re-reads the catalog and vector index; call
    // after they were downloaded or rebuilt while the app was running.
    void reload_data();

    // Whether the catalog exists (the catalog builder has run).
    bool is_ready() const;

    struct Identified {
        std::optional<nlohmann::json> card;       // API-shaped card (+ bbox info), or nullopt
        std::optional<nlohmann::json> bbox_info;  // nullopt only if we bailed before detection ran
    };
    Identified identify(const Image& frame, const std::string& game_hint = "");

    // What detection found in a frame: the card's box, its game when the model knows it, and its outline when the corner
    // model gave one (defined in pipeline_engine.cpp).
    struct DetectResult;

    // Detection only: {bbox, quad, image_width, image_height, game}.
    nlohmann::json detect_bbox_only(const Image& frame);

private:
    struct NameTable {
        std::vector<std::string> keys;                          // normalized names, first-seen order
        std::unordered_map<std::string, std::string> uid_by_key;  // -> uid of one printing
        cardtext::CloseMatchCandidates prepared;                  // `keys` decoded once, for the fuzzy match on every scan
    };
    struct Candidate {
        std::string game, name;
        std::string uid;
        double score;
    };

    // Lazily-loaded models, each attempted once (null if unavailable or the load failed).
    LoadedDetector* detector();
    std::shared_ptr<LoadedCornerDetector> corner_detector();  // shared: an update may drop the engine's copy mid-scan
    Ocr* ocr();
    Embedder* embedder();
    // Shared, because reload_data() drops the engine's copy while scans may still be searching it: a request keeps what
    // this returned until it is done.
    std::shared_ptr<VectorIndex> index();

    std::shared_ptr<const NameTable> names_for(const std::string& game);

    // A catalog connection from a small pool (opening the 270 MB database cold on every scan was a cost of its own).
    // Returned to the pool when the lease goes out of scope; reload_data() empties the pool, as the file may have been replaced.
    class ReaderLease;
    ReaderLease lease_reader();

    // Where the card is in `frame`: the corner model's answer when the mode asks for it and it has one, else the box detector's.
    DetectResult detect_frame(const Image& frame);

    std::string ocr_text(const Image& image);
    std::vector<Candidate> title_candidates(const std::string& game, const Image& warped, size_t limit = 5);
    std::optional<std::vector<float>> embed_art(const Image& warped, const std::string& game);

    std::filesystem::path catalog_path_;
    std::unique_ptr<ModelSource> models_;
    Logger log_;

    std::mutex mu_;  // guards the lazy loaders and the name cache
    bool detector_tried_ = false, corner_tried_ = false, ocr_tried_ = false, embedder_tried_ = false, index_tried_ = false;
    std::atomic<bool> corner_mode_{false};  // set_detection_mode("corner")
    std::optional<LoadedDetector> detector_;
    std::shared_ptr<LoadedCornerDetector> corner_;
    std::unique_ptr<Ocr> ocr_;
    std::unique_ptr<Embedder> embedder_;
    std::shared_ptr<VectorIndex> index_;
    std::map<std::string, std::shared_ptr<const NameTable>> name_cache_;
    unsigned data_generation_ = 0;  // bumped by reload_data(), so a name table built from the old data isn't cached
    std::mutex pool_mu_;
    std::vector<std::unique_ptr<cardcatalog::Reader>> reader_pool_;
    unsigned pool_generation_ = 0;
};

}  // namespace cardscan
