// Image operations the recognizer needs (decode, focus measure, card quad
// detection, perspective warp, crop), on a plain BGR pixel buffer so the rest
// of cardscan and the ML backends never touch OpenCV types.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace cardscan {

// Interleaved HWC, 8-bit, BGR.
struct Image {
    int width = 0;
    int height = 0;
    std::vector<std::uint8_t> bgr;

    bool empty() const { return width <= 0 || height <= 0 || bgr.empty(); }
    const std::uint8_t* data() const { return bgr.data(); }
};

struct PointF {
    float x = 0, y = 0;
};
using Quad = std::array<PointF, 4>;  // top-left, top-right, bottom-right, bottom-left

struct Roi {
    int x0, y0, x1, y1;
};

// Cards are warped to this size before OCR/embedding; the ROIs in pipeline_engine.cpp are in this space.
constexpr int kWarpWidth = 750;
constexpr int kWarpHeight = 1050;

// The largest image decode_image accepts: in bytes as sent, and in the size it declares.
constexpr std::size_t kMaxImageBytes = 32u * 1024u * 1024u;
constexpr std::uint64_t kMaxImageSide = 16384;
constexpr std::uint64_t kMaxImagePixels = 40'000'000;

// Decodes a JPEG or PNG; nullopt if the bytes aren't a readable one, or it is larger than the limits above.
std::optional<Image> decode_image(const std::string& bytes);

// Encodes as JPEG (quality 1-100); nullopt if the image is empty or encoding fails.
std::optional<std::string> encode_jpeg(const Image& image, int quality = 88);

// Focus measure for a full frame — variance of the Laplacian, higher is sharper. Resized to a fixed
// width first so the score is roughly comparable across camera resolutions.
double blur_score(const Image& image);

// Corners of the largest card-like quadrilateral (edge detection + contour approximation covering at
// least 15% of the frame), ordered tl/tr/br/bl; nullopt if nothing convincing was found.
std::optional<Quad> find_card_quad(const Image& frame);

// Whether four corners (top-left, top-right, bottom-right, bottom-left) make a card-shaped outline in a w x h frame: a convex
// quadrilateral, in order, covering at least 1% of the frame. The corner model's answer is checked with this before it is used.
bool quad_is_plausible(const Quad& quad, int width, int height);

// Warps the card inside `quad` (as ordered above) to kWarpWidth x kWarpHeight.
Image warp_quad(const Image& frame, const Quad& quad);

// Warps the detected card quad to kWarpWidth x kWarpHeight; if no clean quad is found, plain-resizes the
// whole frame (still reasonable, since the scan UI already frames the card fairly tightly).
Image warp_perspective(const Image& frame);

// The sub-rectangle [x0,x1) x [y0,y1), clamped to the image (like numpy slicing).
Image crop(const Image& image, const Roi& roi);

}  // namespace cardscan
