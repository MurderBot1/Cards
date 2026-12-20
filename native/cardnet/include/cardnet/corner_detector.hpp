#pragma once
// Card corner detector: a YOLOv8-pose model with four keypoints per card (see native/cardnet/export/export_corner.py).
// For every card it finds it gives the class (game), the box and the four corners of the card face in the card's own
// order (top-left, top-right, bottom-right, bottom-left, as the card is meant to be read), which is what the perspective
// warp wants, even for a card lying sideways or upside down.

#include "cardnet/nms.hpp"
#include "cardnet/ort_session.hpp"

#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace cardnet {

struct CornerPoint {
    float x, y;
};

struct CornerDetection {
    Box box;                           // x0,y0,x1,y1 in the *original* image's pixel space, clamped to it
    std::array<CornerPoint, 4> corners; // TL,TR,BR,BL of the card face, original pixel space (may lie just outside the image)
    std::int32_t class_id;
    float score;
};

// Decodes the raw head output of an exported YOLOv8-pose model with 4 keypoints of (x, y, visibility): (1, 4 + classes + 12,
// anchors), channel-major, as `data[channel * anchors + anchor]`. Box and keypoints are in the letterboxed input space;
// `scale`/`pad_x`/`pad_y` map them back onto the original `w` x `h` image. Applies the score threshold and class-aware
// NMS. Throws std::runtime_error when `channels` can't hold a box, at least one class and the 12 keypoint values.
std::vector<CornerDetection> decode_corner_output(const float* data, std::int64_t channels, std::int64_t anchors, float scale,
                                                  std::int32_t pad_x, std::int32_t pad_y, std::int32_t w, std::int32_t h,
                                                  float conf_threshold, float iou_threshold);

class CornerDetector {
public:
    explicit CornerDetector(const std::string& onnx_path, std::int32_t input_size = 640);

    // `image_bgr` is an interleaved HWC uint8 BGR image, height `h`, width `w`. Sorted by descending score.
    std::vector<CornerDetection> detect(const std::uint8_t* image_bgr, std::int32_t h, std::int32_t w,
                                        float conf_threshold = 0.25f, float iou_threshold = 0.45f);

private:
    OrtSession session_;
    std::int32_t input_size_;
};

} // namespace cardnet
