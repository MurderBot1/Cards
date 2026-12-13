// Expected values below were produced by CPython's difflib / re / str.lower, so these tests
// pin the C++ port to the behavior the Python scanner had.
#include <algorithm>
#include <string>
#include <vector>

#include "cardtext/text.hpp"
#include "cardtest.hpp"

using namespace cardtext;

int main() {
    // ---- normalize_title: Unicode-aware, punctuation -> single spaces
    CHECK_EQ(normalize_title("  Sol  Ring, the/BEST! "), std::string("sol ring the best"));
    CHECK_EQ(normalize_title("Übermut"), std::string("übermut"));
    CHECK_EQ(normalize_title("稲妻の剣!"), std::string("稲妻の剣"));  // non-Latin names survive
    CHECK_EQ(normalize_title("Lightning-Bolt (Alpha)"), std::string("lightning bolt alpha"));
    CHECK_EQ(normalize_title("Привет, МИР!"), std::string("привет мир"));
    CHECK_EQ(normalize_title("Ｆｕｌｌ ＡＢＣ"), std::string("ｆｕｌｌ ａｂｃ"));
    CHECK_EQ(normalize_title("a_b-c"), std::string("a_b c"));  // underscore is a word character
    CHECK_EQ(normalize_title("Ωμέγα ΣΊΣΥΦΟΣ"), std::string("ωμέγα σίσυφος"));  // final sigma -> ς
    CHECK_EQ(normalize_title("İstanbul"), std::string("i stanbul"));  // İ lowercases to i + combining dot (a mark)
    CHECK_EQ(normalize_title("..."), std::string(""));
    CHECK_EQ(normalize_title(""), std::string(""));

    // ---- lower_utf8 / strip_utf8
    CHECK_EQ(lower_utf8("ÜBERMUT Éclair ΩΜΕΓΑ"), std::string("übermut éclair ωμεγα"));
    CHECK_EQ(lower_utf8("ΑΣ ΑΣΑ"), std::string("ας ασα"));  // Σ only becomes ς at the end of a word
    CHECK_EQ(strip_utf8("\t 稲妻 \n"), std::string("稲妻"));
    CHECK_EQ(strip_utf8("\xC2\xA0x\xE3\x80\x80"), std::string("x"));  // NBSP and ideographic space
    CHECK_EQ(strip_utf8("   "), std::string(""));

    // ---- invalid UTF-8 never crashes; it decodes to U+FFFD
    CHECK_EQ(decode_utf8("a\xFF""b").size(), static_cast<size_t>(3));
    CHECK_EQ(encode_utf8(decode_utf8("héllo 稲 \xF0\x9F\x98\x80")), std::string("héllo 稲 \xF0\x9F\x98\x80"));

    // ---- sequence_ratio == difflib.SequenceMatcher(None, a, b).ratio()
    struct R {
        const char *a, *b;
        double expected;
    };
    const R ratios[] = {
        {"lightning bolt", "lightning bolt", 1.0},
        {"l1ghtning b0lt", "lightning bolt", 0.8571428571428571},
        {"lightnin bolt", "lightning bolt", 0.9629629629629629},
        {"completely unrelated gibberish", "lightning bolt", 0.13636363636363635},
        {"abcd", "bcde", 0.75},
        {"", "", 1.0},
        {"a", "", 0.0},
        {"übermut", "ubermut", 0.8571428571428571},
        {"稲妻の剣", "稲妻の剣", 1.0},
        {"稲妻", "稲妻の剣", 0.6666666666666666},
        {"dark magician", "dark magican", 0.96},
        {"sol ring", "soul ring", 0.9411764705882353},
    };
    for (const auto& r : ratios) CHECK_EQ(sequence_ratio(r.a, r.b), r.expected);
    {
        // 300 characters of "abab...": every character is "popular", so difflib's autojunk
        // indexes nothing and the ratio is 0.0 — a quirk the port reproduces on purpose.
        std::string a, b;
        for (int i = 0; i < 150; ++i) a += "ab", b += "ba";
        CHECK_EQ(sequence_ratio(a, b), 0.0);
    }

    // ---- get_close_matches: ordering, cutoff, n, tie-breaking
    const std::vector<std::string> names = {"lightning bolt", "black lotus",     "übermut",
                                            "稲妻の剣",       "lightning helix", "lightning strike",
                                            "bolt",           "dark magician",   "dark magician girl"};
    auto close = [&](const std::string& w, size_t n = 5, double cutoff = 0.55) { return get_close_matches(w, names, n, cutoff); };
    using V = std::vector<std::string>;
    CHECK(close("lightnin bolt") == (V{"lightning bolt", "lightning helix", "lightning strike"}));
    CHECK(close("l1ghtning b0lt") == (V{"lightning bolt", "lightning helix", "lightning strike"}));
    CHECK(close("black lotus") == (V{"black lotus"}));
    CHECK(close("completely unrelated gibberish").empty());
    CHECK(close("dark magic") == (V{"dark magician", "dark magician girl"}));
    CHECK(close("").empty());
    CHECK(close("lightning", 2) == (V{"lightning bolt", "lightning helix"}));  // n truncates, best first
    // equal scores break ties by string, largest first (heapq.nlargest on (score, string))
    CHECK(get_close_matches("abc", {"abd", "abe", "abf", "abx"}, 3, 0.1) == (V{"abx", "abf", "abe"}));
    CHECK(get_close_matches("ab", {"ac", "ad", "ae"}, 2, 0.1) == (V{"ae", "ad"}));

    // ---- the prepared-candidates overload must return exactly what the plain one does (same names, same order),
    // including for non-ASCII names and words, tiny cutoffs, and a list that was prepared for a different list.
    {
        const auto prepared = prepare_close_match_candidates(names);
        const std::vector<std::string> words = {"lightnin bolt", "l1ghtning b0lt", "black lotus", "ubermut", "\xC3\xBC" "bermut", "\xE7\xA8\xB2\xE5\xA6\xBB",
                                                "dark magic", "bolt", "", "zzzz", "lightning", "magician g1rl", "bl4ck lotu5"};
        for (const auto& w : words)
            for (double cutoff : {0.1, 0.55, 0.8})
                for (size_t n : {size_t(1), size_t(3), size_t(20)})
                    CHECK(get_close_matches(w, names, prepared, n, cutoff) == get_close_matches(w, names, n, cutoff));
        const auto other = prepare_close_match_candidates(V{"x"});  // wrong size: falls back to decoding
        CHECK(get_close_matches("dark magic", names, other, 5, 0.55) == get_close_matches("dark magic", names, 5, 0.55));
        // a long list with repeated characters, where quick_ratio's character counting matters
        V many;
        for (int i = 0; i < 400; ++i) many.push_back("card name number " + std::to_string(i) + " aabbcc");
        const auto many_prepared = prepare_close_match_candidates(many);
        for (const std::string w : {"card name number 12 aabbcc", "kard nam number 7 abc", "aabbccaabbcc"})
            CHECK(get_close_matches(w, many, many_prepared, 5, 0.6) == get_close_matches(w, many, 5, 0.6));
    }

    // ---- the early-out must not change the answer: compare with scoring every name and sorting (what difflib does)
    {
        auto reference = [](const std::string& word, const V& list, size_t n, double cutoff) {
            std::vector<std::pair<double, std::string>> scored;
            for (const auto& name : list) {
                double r = sequence_ratio(name, word);  // the candidate is difflib's a, the word its b
                if (r >= cutoff) scored.emplace_back(r, name);
            }
            std::sort(scored.begin(), scored.end(), [](const auto& l, const auto& r) { return l.first != r.first ? l.first > r.first : l.second > r.second; });
            V out;
            for (size_t i = 0; i < scored.size() && i < n; ++i) out.push_back(scored[i].second);
            return out;
        };
        // many near-identical names, so scores tie and the string tie-break matters
        V list;
        const char* stems[] = {"lightning bolt", "lightning helix", "lightning strike", "light of hope", "bolt of lightning", "black lotus", "blacker lotus", "dark ritual", "dark magician", "dark confidant"};
        for (const char* stem : stems)
            for (int i = 0; i < 40; ++i) list.push_back(std::string(stem) + (i % 3 == 0 ? "" : " " + std::to_string(i % 7)));
        list.push_back("\xC3\xBC" "bermut");
        list.push_back("\xE7\xA8\xB2\xE5\xA6\xBB\xE3\x81\xAE\xE5\x89\xA3");
        const auto prepared = prepare_close_match_candidates(list);
        for (const std::string w : {"lightning bolt", "lightnin bolt", "blak lotus", "dark", "light", "dark magic", "zzz", "bolt", "lightning bolt 3", "\xC3\xBC" "bermut"})
            for (double cutoff : {0.3, 0.55, 0.75})
                for (size_t n : {size_t(1), size_t(2), size_t(5), size_t(50), size_t(500)}) {
                    CloseMatchStats stats;
                    const V got = get_close_matches(w, list, prepared, n, cutoff, &stats);
                    CHECK(got == reference(w, list, n, cutoff));
                    CHECK(stats.pruned <= stats.passed_bounds && stats.passed_bounds <= stats.candidates);
                }
        CHECK(get_close_matches("dark", list, prepared, 0, 0.3).empty());  // n = 0
    }

    // ---- collector number on old frames (no set code printed)
    CHECK_EQ(parse_collector_number("Kev Walker TM & (c) 2013 Wizards of the Coast 2/249"), std::string("2"));
    CHECK_EQ(parse_collector_number("146/249 R"), std::string("146"));
    CHECK_EQ(parse_collector_number("012 / 249"), std::string("12"));    // spaces around the slash, leading zero
    CHECK_EQ(parse_collector_number("(c) 2013 Wizards of the Coast"), std::string(""));  // a year is not a number/total
    CHECK_EQ(parse_collector_number("250/249"), std::string(""));        // can't be above the set size
    CHECK_EQ(parse_collector_number("x 12345/249"), std::string(""));    // too many digits to be a collector number
    CHECK_EQ(parse_collector_number("note 7/3 then 5/249"), std::string("5"));  // the first plausible one
    CHECK_EQ(parse_collector_number(""), std::string(""));

    // ---- exact-identifier patterns
    {
        auto m = parse_mtg_primary("m10 146/249 R");
        CHECK(m.has_value());
        if (m) {
            CHECK_EQ(m->set_code, std::string("M10"));  // OCR text is upper-cased first
            CHECK_EQ(m->collector_number, std::string("146"));
        }
        auto dot = parse_mtg_primary("LEA \xC2\xB7 232/302");  // "·" separator
        CHECK(dot && dot->set_code == "LEA" && dot->collector_number == "232");
        CHECK(!parse_mtg_primary("no identifier here").has_value());
        CHECK(!parse_mtg_primary("AB 12/13").has_value());  // set codes are 3-5 characters

        auto pk = parse_pokemon_modern("sv3 025/197");
        CHECK(pk && pk->set_code == "SV3" && pk->collector_number == "025");
        CHECK(!parse_pokemon_modern("025/197").has_value());  // modern needs a set code
        auto vintage = parse_pokemon_vintage("4/102");
        CHECK(vintage && *vintage == "4");
        CHECK(!parse_pokemon_vintage("nothing").has_value());

        auto pass = parse_yugioh_passcode("46986414");
        CHECK(pass && *pass == "46986414");
        CHECK(parse_yugioh_passcode("x 12345678 y").value_or("") == "12345678");
        CHECK(!parse_yugioh_passcode("1234567").has_value());  // 7 digits is not a passcode
        auto code = parse_yugioh_set_code("lob-en005");
        CHECK(code && *code == "LOB-EN005");
        CHECK(!parse_yugioh_set_code("LOB005").has_value());
    }

    return cardtest::finish("cardtext");
}
