#include "cardnet/yolo_detector.hpp"

#include "cardnet/letterbox.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace cardnet {

YoloDetector::YoloDetector(const std::string& onnx_path, std::int32_t input_size)
    : session_(onnx_path), input_size_(input_size) {}

std::vector<Detection> YoloDetector::detect(const std::uint8_t* image_bgr, std::int32_t h, std::int32_t w,
                                             float conf_threshold, float iou_threshold) {
    Letterbox lb = letterbox_resize(image_bgr, h, w, input_size_);
    auto outputs = session_.run(lb.chw.data(), {1, 3, input_size_, input_size_});
    if (outputs.empty()) throw std::runtime_error("cardnet: YOLO ONNX model produced no output");

    const auto& out = outputs[0];
    // ultralytics' `model.export(format="onnx")` (NMS left out of the
    // graph) produces (1, 4 + num_classes, num_anchors): box params come
    // first (cx, cy, w, h, in the letterboxed input_size x input_size
    // space), then one already-sigmoid-activated score row per class —
    // channel-major, *not* the (1, num_anchors, 4+num_classes) layout
    // you'd get from a naive "one row per detection" mental model.
    if (out.shape.size() != 3 || out.shape[0] != 1) {
        throw std::runtime_error("cardnet: unexpected YOLO output rank/batch (expected (1, C, N))");
    }
    std::int64_t C = out.shape[1], N = out.shape[2];
    std::int64_t num_classes = C - 4;
    if (num_classes <= 0) throw std::runtime_error("cardnet: YOLO output has no class score rows");

    std::vector<Box> boxes;
    std::vector<float> scores;
    std::vector<std::int32_t> class_ids;
    boxes.reserve(N);
    scores.reserve(N);
    class_ids.reserve(N);

    const float* data = out.data.data();
    for (std::int64_t a = 0; a < N; ++a) {
        float cx = data[0 * N + a], cy = data[1 * N + a], bw = data[2 * N + a], bh = data[3 * N + a];
        float best_score = -1.f;
        std::int32_t best_class = 0;
        for (std::int64_t c = 0; c < num_classes; ++c) {
            float s = data[(4 + c) * N + a];
            if (s > best_score) { best_score = s; best_class = static_cast<std::int32_t>(c); }
        }
        if (best_score < conf_threshold) continue;
        boxes.push_back({cx - bw / 2.f, cy - bh / 2.f, cx + bw / 2.f, cy + bh / 2.f});
        scores.push_back(best_score);
        class_ids.push_back(best_class);
    }

    auto keep = nms(boxes, scores, class_ids, iou_threshold);

    std::vector<Detection> results;
    results.reserve(keep.size());
    for (std::int32_t i : keep) {
        float x0 = std::clamp((boxes[i].x0 - lb.pad_x) / lb.scale, 0.f, float(w - 1));
        float y0 = std::clamp((boxes[i].y0 - lb.pad_y) / lb.scale, 0.f, float(h - 1));
        float x1 = std::clamp((boxes[i].x1 - lb.pad_x) / lb.scale, 0.f, float(w - 1));
        float y1 = std::clamp((boxes[i].y1 - lb.pad_y) / lb.scale, 0.f, float(h - 1));
        results.push_back({Box{x0, y0, x1, y1}, class_ids[i], scores[i]});
    }
    return results;
}

} // namespace cardnet
