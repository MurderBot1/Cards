#include "cardnet/corner_detector.hpp"

#include <algorithm>
#include <stdexcept>

namespace cardnet {

namespace {
constexpr std::int64_t kKeypoints = 4, kKeypointValues = 3;  // x, y, visibility per corner
}

std::vector<CornerDetection> decode_corner_output(const float* data, std::int64_t channels, std::int64_t anchors, float scale,
                                                  std::int32_t pad_x, std::int32_t pad_y, std::int32_t w, std::int32_t h,
                                                  float conf_threshold, float iou_threshold) {
    const std::int64_t classes = channels - 4 - kKeypoints * kKeypointValues;
    if (classes <= 0) throw std::runtime_error("cardnet: corner model output has no room for classes and 4 keypoints");
    const std::int64_t N = anchors;

    std::vector<Box> boxes;
    std::vector<float> scores;
    std::vector<std::int32_t> class_ids;
    std::vector<std::int64_t> source;  // anchor index of each candidate
    for (std::int64_t a = 0; a < N; ++a) {
        float best = -1.f;
        std::int32_t best_class = 0;
        for (std::int64_t c = 0; c < classes; ++c) {
            float s = data[(4 + c) * N + a];
            if (s > best) { best = s; best_class = static_cast<std::int32_t>(c); }
        }
        if (best < conf_threshold) continue;
        float cx = data[0 * N + a], cy = data[1 * N + a], bw = data[2 * N + a], bh = data[3 * N + a];
        boxes.push_back({cx - bw / 2.f, cy - bh / 2.f, cx + bw / 2.f, cy + bh / 2.f});
        scores.push_back(best);
        class_ids.push_back(best_class);
        source.push_back(a);
    }

    std::vector<CornerDetection> out;
    for (std::int32_t i : nms(boxes, scores, class_ids, iou_threshold)) {
        CornerDetection d;
        d.box = {std::clamp((boxes[i].x0 - pad_x) / scale, 0.f, float(w - 1)), std::clamp((boxes[i].y0 - pad_y) / scale, 0.f, float(h - 1)),
                 std::clamp((boxes[i].x1 - pad_x) / scale, 0.f, float(w - 1)), std::clamp((boxes[i].y1 - pad_y) / scale, 0.f, float(h - 1))};
        const std::int64_t a = source[i];
        for (std::int64_t k = 0; k < kKeypoints; ++k) {
            const std::int64_t row = 4 + classes + k * kKeypointValues;
            d.corners[k] = {(data[row * N + a] - pad_x) / scale, (data[(row + 1) * N + a] - pad_y) / scale};
        }
        d.class_id = class_ids[i];
        d.score = scores[i];
        out.push_back(d);
    }
    return out;
}

} // namespace cardnet
