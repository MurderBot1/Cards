#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>

#include <cmath>

#include "cardscan/image.hpp"
#include "cardtest.hpp"

using namespace cardscan;

static std::string encode(const cv::Mat& m, const char* ext) {
    std::vector<uchar> buf;
    cv::imencode(ext, m, buf);
    return std::string(buf.begin(), buf.end());
}

static Image to_image(const cv::Mat& m) {
    Image im;
    im.width = m.cols;
    im.height = m.rows;
    im.bgr.assign(m.data, m.data + m.total() * m.elemSize());
    return im;
}

// A dark frame with a bright, slightly rotated "card" whose corners are known.
static cv::Mat card_frame(std::array<cv::Point, 4>& corners) {
    cv::Mat frame(600, 800, CV_8UC3, cv::Scalar(30, 30, 30));
    corners = {cv::Point(180, 90), cv::Point(560, 70), cv::Point(590, 520), cv::Point(210, 545)};
    std::vector<cv::Point> poly(corners.begin(), corners.end());
    cv::fillConvexPoly(frame, poly, cv::Scalar(230, 235, 240));
    return frame;
}

int main() {
    // ---- quad_is_plausible: card-shaped outlines only
    {
        const Quad ok = {{{100.f, 100.f}, {400.f, 110.f}, {390.f, 500.f}, {95.f, 490.f}}};
        CHECK(quad_is_plausible(ok, 800, 600));
        // the other winding (a mirrored/flipped detection) is still a fine convex outline
        const Quad flipped = {{{100.f, 100.f}, {95.f, 490.f}, {390.f, 500.f}, {400.f, 110.f}}};
        CHECK(quad_is_plausible(flipped, 800, 600));
        const Quad bowtie = {{{100.f, 100.f}, {390.f, 500.f}, {400.f, 110.f}, {95.f, 490.f}}};
        CHECK(!quad_is_plausible(bowtie, 800, 600));
        const Quad dent = {{{100.f, 100.f}, {400.f, 100.f}, {250.f, 200.f}, {100.f, 500.f}}};  // one corner folded inwards: concave
        CHECK(!quad_is_plausible(dent, 800, 600));
        const Quad speck = {{{10.f, 10.f}, {30.f, 10.f}, {30.f, 30.f}, {10.f, 30.f}}};
        CHECK(!quad_is_plausible(speck, 800, 600));
        const Quad line = {{{100.f, 100.f}, {200.f, 100.f}, {300.f, 100.f}, {400.f, 100.f}}};
        CHECK(!quad_is_plausible(line, 800, 600));
        CHECK(!quad_is_plausible(ok, 0, 0));
        const float nan = std::nanf("");
        const Quad bad = {{{nan, 100.f}, {400.f, 110.f}, {390.f, 500.f}, {95.f, 490.f}}};
        CHECK(!quad_is_plausible(bad, 800, 600));
    }

    // ---- warp_quad: the corners are in the card's own order, so a card lying upside down still comes out upright
    {
        // a card with a red patch at its top-left and a green patch at its bottom-right, drawn upside down in the frame
        cv::Mat frame(600, 800, CV_8UC3, cv::Scalar(30, 30, 30));
        std::vector<cv::Point> poly = {{180, 90}, {560, 70}, {590, 520}, {210, 545}};
        cv::fillConvexPoly(frame, poly, cv::Scalar(230, 235, 240));
        cv::circle(frame, cv::Point(540, 500), 25, cv::Scalar(0, 0, 255), -1);   // red, near screen bottom-right
        cv::circle(frame, cv::Point(230, 110), 25, cv::Scalar(0, 255, 0), -1);   // green, near screen top-left
        // card order: its top-left is the frame's bottom-right corner, going round the card
        const Quad upside_down = {{{590.f, 520.f}, {210.f, 545.f}, {180.f, 90.f}, {560.f, 70.f}}};
        Image w = warp_quad(to_image(frame), upside_down);
        CHECK_EQ(w.width, kWarpWidth);
        CHECK_EQ(w.height, kWarpHeight);
        auto px = [&](int x, int y) { return std::array<int, 3>{w.bgr[(static_cast<size_t>(y) * w.width + x) * 3], w.bgr[(static_cast<size_t>(y) * w.width + x) * 3 + 1], w.bgr[(static_cast<size_t>(y) * w.width + x) * 3 + 2]}; };
        auto red = px(70, 80);                       // near the warped top-left: the red patch
        CHECK(red[2] > 200 && red[0] < 60 && red[1] < 60);
        auto green = px(kWarpWidth - 70, kWarpHeight - 80);  // near the warped bottom-right: the green patch
        CHECK(green[1] > 200 && green[0] < 60 && green[2] < 60);
        // the screen-ordered quad (what the contour search returns) leaves the same card upside down
        auto q = find_card_quad(to_image(frame));
        CHECK(q.has_value());
    }

    // ---- decode_image
    {
        cv::Mat m(40, 60, CV_8UC3, cv::Scalar(10, 20, 30));
        for (const char* ext : {".png", ".jpg"}) {
            auto img = decode_image(encode(m, ext));
            CHECK(img.has_value());
            if (img) {
                CHECK_EQ(img->width, 60);
                CHECK_EQ(img->height, 40);
                CHECK_EQ(img->bgr.size(), static_cast<size_t>(60 * 40 * 3));
            }
        }
        auto png = decode_image(encode(m, ".png"));
        CHECK(png && png->bgr[0] == 10 && png->bgr[1] == 20 && png->bgr[2] == 30);  // BGR order, lossless
        CHECK(!decode_image("").has_value());
        CHECK(!decode_image("definitely not an image").has_value());
        CHECK(!decode_image(std::string(1000, '\x7f')).has_value());
        CHECK(!decode_image(encode(m, ".bmp")).has_value());  // only JPEG and PNG reach a decoder

        // a header declaring far more pixels than the limit is refused before anything is allocated for them
        auto put16 = [](std::string& s, size_t at, unsigned v) {
            s[at] = static_cast<char>(v >> 8);
            s[at + 1] = static_cast<char>(v & 0xFF);
        };
        std::string huge_png = encode(m, ".png");
        put16(huge_png, 18, 32768);  // IHDR width and height (big-endian, low halves)
        put16(huge_png, 22, 32768);
        CHECK(!decode_image(huge_png).has_value());
        std::string huge_jpg = encode(m, ".jpg");
        const size_t sof = huge_jpg.find("\xFF\xC0");
        CHECK(sof != std::string::npos);
        if (sof != std::string::npos) {
            put16(huge_jpg, sof + 5, 32768);
            put16(huge_jpg, sof + 7, 32768);
            CHECK(!decode_image(huge_jpg).has_value());
        }
        std::string junk_jpg = encode(m, ".jpg");
        junk_jpg.insert(2, "junk");  // bytes between markers: refused rather than guessed at
        CHECK(!decode_image(junk_jpg).has_value());
        std::string padded = encode(m, ".jpg") + std::string(kMaxImageBytes, '\0');
        CHECK(!decode_image(padded).has_value());
    }

    // ---- blur_score: sharp > blurred, roughly resolution-independent, flat == 0
    {
        cv::Mat sharp(480, 640, CV_8UC3);
        for (int y = 0; y < sharp.rows; ++y)
            for (int x = 0; x < sharp.cols; ++x)
                sharp.at<cv::Vec3b>(y, x) = (((x / 8) + (y / 8)) % 2) ? cv::Vec3b(240, 240, 240) : cv::Vec3b(15, 15, 15);
        cv::Mat blurred;
        cv::GaussianBlur(sharp, blurred, cv::Size(0, 0), 6);
        double s = blur_score(to_image(sharp)), b = blur_score(to_image(blurred));
        CHECK(s > 10 * b);
        CHECK(s > 90);  // clears the strictest "high" quality threshold
        CHECK(b < 15);  // fails even the "low" one
        CHECK_EQ(blur_score(to_image(cv::Mat(300, 300, CV_8UC3, cv::Scalar(100, 100, 100)))), 0.0);

        // the same scene at 4x the pixel count scores about the same (scores are taken at width 600)
        cv::Mat big;
        cv::resize(sharp, big, cv::Size(), 4, 4, cv::INTER_NEAREST);
        double sb = blur_score(to_image(big));
        CHECK(sb > 0.2 * s && sb < 5 * s);
        CHECK_EQ(blur_score(Image{}), 0.0);
    }

    // ---- find_card_quad: corners come back ordered tl/tr/br/bl, close to where they were drawn
    {
        std::array<cv::Point, 4> c;
        cv::Mat frame = card_frame(c);
        auto quad = find_card_quad(to_image(frame));
        CHECK(quad.has_value());
        if (quad) {
            for (int i = 0; i < 4; ++i) {
                double d = std::hypot((*quad)[i].x - c[i].x, (*quad)[i].y - c[i].y);
                CHECK(d < 8.0);  // the dilation fattens the outline by a pixel or two
            }
        }
        // a frame with nothing card-like in it -> no quad
        CHECK(!find_card_quad(to_image(cv::Mat(300, 400, CV_8UC3, cv::Scalar(90, 90, 90)))).has_value());
        // a small rectangle (< 15% of the frame) is not a card
        cv::Mat small(600, 800, CV_8UC3, cv::Scalar(30, 30, 30));
        cv::rectangle(small, cv::Point(100, 100), cv::Point(200, 220), cv::Scalar(230, 230, 230), cv::FILLED);
        CHECK(!find_card_quad(to_image(small)).has_value());
        CHECK(!find_card_quad(Image{}).has_value());
    }

    // ---- warp_perspective: card quad -> 750x1050 with the card filling the frame
    {
        std::array<cv::Point, 4> c;
        cv::Mat frame = card_frame(c);
        Image warped = warp_perspective(to_image(frame));
        CHECK_EQ(warped.width, kWarpWidth);
        CHECK_EQ(warped.height, kWarpHeight);
        auto px = [&](int x, int y) { return warped.bgr[(static_cast<size_t>(y) * warped.width + x) * 3]; };
        CHECK(px(375, 525) > 200);  // centre: card colour
        CHECK(px(100, 100) > 200);  // interior near the corners is card, not the dark background
        CHECK(px(650, 950) > 200);

        // no quad -> the whole frame, resized
        Image plain = warp_perspective(to_image(cv::Mat(300, 400, CV_8UC3, cv::Scalar(90, 90, 90))));
        CHECK_EQ(plain.width, kWarpWidth);
        CHECK_EQ(plain.height, kWarpHeight);
    }

    // ---- crop: sub-rectangle, clamped like numpy slicing
    {
        cv::Mat m(100, 200, CV_8UC3);
        for (int y = 0; y < 100; ++y)
            for (int x = 0; x < 200; ++x) m.at<cv::Vec3b>(y, x) = cv::Vec3b(x, y, 7);
        Image im = to_image(m);
        Image c = crop(im, {10, 20, 50, 70});
        CHECK_EQ(c.width, 40);
        CHECK_EQ(c.height, 50);
        CHECK(c.bgr[0] == 10 && c.bgr[1] == 20 && c.bgr[2] == 7);  // top-left pixel
        size_t last = (static_cast<size_t>(c.height) * c.width - 1) * 3;
        CHECK(c.bgr[last] == 49 && c.bgr[last + 1] == 69);  // bottom-right pixel
        Image clamped = crop(im, {150, 50, 999, 999});
        CHECK_EQ(clamped.width, 50);
        CHECK_EQ(clamped.height, 50);
        CHECK(crop(im, {50, 50, 50, 80}).empty());   // zero width
        CHECK(crop(im, {300, 0, 400, 50}).empty());  // entirely outside
    }

    // ---- blur score of a very wide, flat picture (scaled down, its height rounds to nothing)
    {
        Image strip = to_image(cv::Mat(2, 5000, CV_8UC3, cv::Scalar(90, 90, 90)));
        CHECK_EQ(blur_score(strip), 0.0);
    }

    return cardtest::finish("cardscan image");
}
