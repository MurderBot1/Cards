#pragma once
// Ultralytics' own preprocessing, shared by the YOLO detectors: resize preserving aspect ratio so the image fits within
// size x size, pad the rest with mid-gray (114/255), convert BGR->RGB, scale to [0,1], and lay out as CHW.

#include <cstdint>
#include <vector>

namespace cardnet {

struct Letterbox {
    std::vector<float> chw; // 3*size*size, RGB, normalized to [0,1]
    float scale;
    std::int32_t pad_x, pad_y;
};

// `src` is an interleaved HWC uint8 BGR image (OpenCV convention).
Letterbox letterbox_resize(const std::uint8_t* src, std::int32_t src_h, std::int32_t src_w, std::int32_t size);

} // namespace cardnet
