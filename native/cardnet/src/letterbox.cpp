#include "cardnet/letterbox.hpp"

#include <algorithm>
#include <cmath>

namespace cardnet {


// Ultralytics' own preprocessing: resize preserving aspect ratio so the
// image fits within size x size, pad the rest with mid-gray (114/255),
// convert BGR->RGB, scale to [0,1], and lay out as CHW.
Letterbox letterbox_resize(const std::uint8_t* src, std::int32_t src_h, std::int32_t src_w, std::int32_t size) {
    float scale = std::min(static_cast<float>(size) / src_w, static_cast<float>(size) / src_h);
    std::int32_t new_w = std::max(1, static_cast<std::int32_t>(std::lround(src_w * scale)));
    std::int32_t new_h = std::max(1, static_cast<std::int32_t>(std::lround(src_h * scale)));
    std::int32_t pad_x = (size - new_w) / 2;
    std::int32_t pad_y = (size - new_h) / 2;

    std::vector<float> chw(static_cast<std::size_t>(3) * size * size, 114.f / 255.f);
    float scale_y = static_cast<float>(src_h) / new_h;
    float scale_x = static_cast<float>(src_w) / new_w;

    for (std::int32_t dy = 0; dy < new_h; ++dy) {
        float sy = std::clamp((dy + 0.5f) * scale_y - 0.5f, 0.f, float(src_h - 1));
        std::int32_t y0 = static_cast<std::int32_t>(sy);
        std::int32_t y1 = std::min(y0 + 1, src_h - 1);
        float fy = sy - y0;
        for (std::int32_t dx = 0; dx < new_w; ++dx) {
            float sx = std::clamp((dx + 0.5f) * scale_x - 0.5f, 0.f, float(src_w - 1));
            std::int32_t x0 = static_cast<std::int32_t>(sx);
            std::int32_t x1 = std::min(x0 + 1, src_w - 1);
            float fx = sx - x0;

            std::int32_t out_y = pad_y + dy, out_x = pad_x + dx;
            for (int c = 0; c < 3; ++c) {
                int sc = 2 - c; // BGR source -> RGB destination
                float v00 = src[(static_cast<std::size_t>(y0) * src_w + x0) * 3 + sc];
                float v01 = src[(static_cast<std::size_t>(y0) * src_w + x1) * 3 + sc];
                float v10 = src[(static_cast<std::size_t>(y1) * src_w + x0) * 3 + sc];
                float v11 = src[(static_cast<std::size_t>(y1) * src_w + x1) * 3 + sc];
                float top = v00 + (v01 - v00) * fx;
                float bot = v10 + (v11 - v10) * fx;
                float val = (top + (bot - top) * fy) / 255.f;
                chw[static_cast<std::size_t>(c) * size * size + out_y * size + out_x] = val;
            }
        }
    }
    return {std::move(chw), scale, pad_x, pad_y};
}

} // namespace cardnet
