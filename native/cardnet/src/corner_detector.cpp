#include "cardnet/corner_detector.hpp"

#include "cardnet/letterbox.hpp"

#include <stdexcept>

namespace cardnet {

CornerDetector::CornerDetector(const std::string& onnx_path, std::int32_t input_size)
    : session_(onnx_path), input_size_(input_size) {}

std::vector<CornerDetection> CornerDetector::detect(const std::uint8_t* image_bgr, std::int32_t h, std::int32_t w,
                                                    float conf_threshold, float iou_threshold) {
    Letterbox lb = letterbox_resize(image_bgr, h, w, input_size_);
    auto outputs = session_.run(lb.chw.data(), {1, 3, input_size_, input_size_});
    if (outputs.empty()) throw std::runtime_error("cardnet: corner model produced no output");
    const auto& out = outputs[0];
    if (out.shape.size() != 3 || out.shape[0] != 1) throw std::runtime_error("cardnet: unexpected corner model output rank/batch (expected (1, C, N))");
    return decode_corner_output(out.data.data(), out.shape[1], out.shape[2], lb.scale, lb.pad_x, lb.pad_y, w, h, conf_threshold, iou_threshold);
}

} // namespace cardnet
