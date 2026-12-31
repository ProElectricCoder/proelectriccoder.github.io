// cubicGradient() from ElectronCSS (CubicGradient.js) for native code. Header only, no dependencies.
//
//   auto stops = cubic::gradient({5,5,16}, {0,51,68}, 20, 3.0);
//
// Each stop has a position t in [0,1] and a colour eased by t^power.
#pragma once

#include <cmath>
#include <cstdint>
#include <vector>

namespace cubic {

struct Color { std::uint8_t r = 0, g = 0, b = 0, a = 255; };
struct Stop { float t; Color color; };

inline Color mix(Color from, Color to, double t)
{
    const auto ch = [t](std::uint8_t x, std::uint8_t y) {
        return static_cast<std::uint8_t>(std::lround(x + (y - x) * t));
    };
    return { ch(from.r, to.r), ch(from.g, to.g), ch(from.b, to.b), ch(from.a, to.a) };
}

inline std::vector<Stop> gradient(Color start, Color end, int steps = 32, double power = 3.0)
{
    if (steps < 1) steps = 1;
    std::vector<Stop> stops;
    stops.reserve(static_cast<std::size_t>(steps) + 1);
    for (int i = 0; i <= steps; ++i) {
        const double t = static_cast<double>(i) / steps;
        stops.push_back({ static_cast<float>(t), mix(start, end, std::pow(t, power)) });
    }
    return stops;
}

}
