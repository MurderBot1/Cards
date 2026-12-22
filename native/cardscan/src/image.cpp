#include "cardscan/image.hpp"

#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>

#include <algorithm>
#include <cmath>
#include <cstring>

namespace cardscan {

namespace {

// Zero-copy cv::Mat view over an Image's pixels.
cv::Mat view(const Image& im) {
    return cv::Mat(im.height, im.width, CV_8UC3, const_cast<std::uint8_t*>(im.bgr.data()));
}

Image from_mat(const cv::Mat& m) {
    cv::Mat c = m.isContinuous() ? m : m.clone();
    Image out;
    out.width = c.cols;
    out.height = c.rows;
    out.bgr.assign(c.data, c.data + c.total() * c.elemSize());
    return out;
}

constexpr int kBlurResizeWidth = 600;

// The size a JPEG or PNG declares, without decoding anything; false for any other format or a header we can't follow.
bool image_size(const std::string& bytes, std::uint64_t& width, std::uint64_t& height) {
    const auto* b = reinterpret_cast<const std::uint8_t*>(bytes.data());
    const size_t n = bytes.size();
    auto be16 = [&](size_t i) { return static_cast<std::uint32_t>(b[i]) << 8 | b[i + 1]; };
    auto be32 = [&](size_t i) { return be16(i) << 16 | be16(i + 2); };
    if (n >= 24 && std::memcmp(b, "\x89PNG\r\n\x1a\n", 8) == 0) {
        if (be32(8) != 13 || std::memcmp(b + 12, "IHDR", 4) != 0) return false;  // IHDR must come first
        width = be32(16);
        height = be32(20);
        return true;
    }
    if (n < 4 || b[0] != 0xFF || b[1] != 0xD8 || b[2] != 0xFF) return false;
    // Walk the JPEG's marker segments to the first start-of-frame. Strict: anything between segments is refused, so the
    // decoder can't find a different frame header from the one checked here.
    for (size_t i = 2; i + 1 < n;) {
        if (b[i] != 0xFF) return false;
        const std::uint8_t marker = b[i + 1];
        if (marker == 0xFF) { ++i; continue; }                                             // fill byte
        if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }  // no length
        if (marker == 0x00 || marker == 0xD8 || marker == 0xD9 || marker == 0xDA || i + 4 > n) return false;
        const size_t length = be16(i + 2);
        if (length < 2) return false;
        if (marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC) {
            if (length < 7 || i + 9 > n) return false;
            height = be16(i + 5);
            width = be16(i + 7);
            return true;
        }
        i += 2 + length;
    }
    return false;
}

Quad order_corners(const std::array<cv::Point2f, 4>& pts) {
    // tl has the smallest x+y, br the largest; tr has the smallest y-x, bl the largest.
    // (first index wins ties, like numpy's argmin/argmax)
    int tl = 0, br = 0, tr = 0, bl = 0;
    for (int i = 1; i < 4; ++i) {
        float s = pts[i].x + pts[i].y, d = pts[i].y - pts[i].x;
        if (s < pts[tl].x + pts[tl].y) tl = i;
        if (s > pts[br].x + pts[br].y) br = i;
        if (d < pts[tr].y - pts[tr].x) tr = i;
        if (d > pts[bl].y - pts[bl].x) bl = i;
    }
    auto pt = [&](int i) { return PointF{pts[i].x, pts[i].y}; };
    return {pt(tl), pt(tr), pt(br), pt(bl)};
}

}  // namespace

std::optional<Image> decode_image(const std::string& bytes) {
    // A few MB of JPEG or PNG can declare gigabytes of pixels, so the size is read and checked before decoding. Only
    // those two formats (what cameras, the page and the card sites produce) reach a decoder at all.
    std::uint64_t width = 0, height = 0;
    if (bytes.size() > kMaxImageBytes || !image_size(bytes, width, height) || width == 0 || height == 0 ||
        width > kMaxImageSide || height > kMaxImageSide || width * height > kMaxImagePixels)
        return std::nullopt;
    cv::Mat raw(1, static_cast<int>(bytes.size()), CV_8UC1, const_cast<char*>(bytes.data()));
    cv::Mat img;
    try {
        img = cv::imdecode(raw, cv::IMREAD_COLOR);
    } catch (const cv::Exception&) {
        return std::nullopt;
    }
    if (img.empty()) return std::nullopt;
    return from_mat(img);
}

std::optional<std::string> encode_jpeg(const Image& image, int quality) {
    if (image.empty()) return std::nullopt;
    std::vector<std::uint8_t> buf;
    try {
        if (!cv::imencode(".jpg", view(image), buf, {cv::IMWRITE_JPEG_QUALITY, quality})) return std::nullopt;
    } catch (const cv::Exception&) {
        return std::nullopt;
    }
    return std::string(buf.begin(), buf.end());
}

double blur_score(const Image& image) {
    if (image.empty()) return 0.0;
    cv::Mat bgr = view(image);
    if (bgr.cols > kBlurResizeWidth) {
        double scale = static_cast<double>(kBlurResizeWidth) / bgr.cols;
        cv::Mat resized;
        // (at least one row: a very wide, flat picture would otherwise round to none, which OpenCV refuses)
        cv::resize(bgr, resized, cv::Size(kBlurResizeWidth, std::max(1, static_cast<int>(bgr.rows * scale))), 0, 0, cv::INTER_AREA);
        bgr = resized;
    }
    cv::Mat gray, lap;
    cv::cvtColor(bgr, gray, cv::COLOR_BGR2GRAY);
    cv::Laplacian(gray, lap, CV_64F);
    cv::Scalar mean, stddev;
    cv::meanStdDev(lap, mean, stddev);
    return stddev[0] * stddev[0];  // population variance
}

std::optional<Quad> find_card_quad(const Image& frame) {
    if (frame.empty()) return std::nullopt;
    cv::Mat gray;
    cv::cvtColor(view(frame), gray, cv::COLOR_BGR2GRAY);
    cv::GaussianBlur(gray, gray, cv::Size(5, 5), 0);
    cv::Mat edges;
    cv::Canny(gray, edges, 50, 150);
    cv::dilate(edges, edges, cv::Mat::ones(3, 3, CV_8U), cv::Point(-1, -1), 1);
    std::vector<std::vector<cv::Point>> contours;
    cv::findContours(edges, contours, cv::RETR_EXTERNAL, cv::CHAIN_APPROX_SIMPLE);

    const double frame_area = static_cast<double>(frame.height) * frame.width;
    std::vector<cv::Point> best;
    double best_area = 0;
    for (const auto& c : contours) {
        double peri = cv::arcLength(c, true);
        std::vector<cv::Point> approx;
        cv::approxPolyDP(c, approx, 0.02 * peri, true);
        double area = cv::contourArea(approx);
        if (approx.size() == 4 && area > 0.15 * frame_area && area > best_area) {
            best = approx;
            best_area = area;
        }
    }
    if (best.empty()) return std::nullopt;
    std::array<cv::Point2f, 4> pts;
    for (int i = 0; i < 4; ++i) pts[i] = cv::Point2f(static_cast<float>(best[i].x), static_cast<float>(best[i].y));
    return order_corners(pts);
}

bool quad_is_plausible(const Quad& quad, int width, int height) {
    if (width <= 0 || height <= 0) return false;
    double area2 = 0;      // twice the signed area (shoelace)
    int turns_pos = 0, turns_neg = 0;
    for (int i = 0; i < 4; ++i) {
        const PointF &a = quad[i], &b = quad[(i + 1) % 4], &c = quad[(i + 2) % 4];
        if (!std::isfinite(a.x) || !std::isfinite(a.y)) return false;
        area2 += static_cast<double>(a.x) * b.y - static_cast<double>(b.x) * a.y;
        const double cross = (static_cast<double>(b.x) - a.x) * (static_cast<double>(c.y) - b.y) - (static_cast<double>(b.y) - a.y) * (static_cast<double>(c.x) - b.x);
        if (cross > 0) ++turns_pos; else if (cross < 0) ++turns_neg;
    }
    const bool convex = turns_pos == 4 || turns_neg == 4;  // every corner turns the same way
    return convex && std::fabs(area2) / 2 >= 0.01 * static_cast<double>(width) * height;
}

Image warp_quad(const Image& frame, const Quad& quad) {
    cv::Point2f from[4], to[4] = {{0, 0},
                                  {static_cast<float>(kWarpWidth), 0},
                                  {static_cast<float>(kWarpWidth), static_cast<float>(kWarpHeight)},
                                  {0, static_cast<float>(kWarpHeight)}};
    for (int i = 0; i < 4; ++i) from[i] = cv::Point2f(quad[i].x, quad[i].y);
    cv::Mat matrix = cv::getPerspectiveTransform(from, to), out;
    cv::warpPerspective(view(frame), out, matrix, cv::Size(kWarpWidth, kWarpHeight));
    return from_mat(out);
}

Image warp_perspective(const Image& frame) {
    if (auto quad = find_card_quad(frame)) return warp_quad(frame, *quad);
    cv::Mat out;
    cv::resize(view(frame), out, cv::Size(kWarpWidth, kWarpHeight));
    return from_mat(out);
}

Image crop(const Image& image, const Roi& roi) {
    int x0 = std::clamp(roi.x0, 0, image.width), x1 = std::clamp(roi.x1, 0, image.width);
    int y0 = std::clamp(roi.y0, 0, image.height), y1 = std::clamp(roi.y1, 0, image.height);
    Image out;
    if (x1 <= x0 || y1 <= y0) return out;
    out.width = x1 - x0;
    out.height = y1 - y0;
    out.bgr.resize(static_cast<size_t>(out.width) * out.height * 3);
    for (int y = 0; y < out.height; ++y) {
        const std::uint8_t* src = image.bgr.data() + (static_cast<size_t>(y0 + y) * image.width + x0) * 3;
        std::copy(src, src + static_cast<size_t>(out.width) * 3, out.bgr.data() + static_cast<size_t>(y) * out.width * 3);
    }
    return out;
}

}  // namespace cardscan
