# ElectronCSS

Two small JavaScript modules that make CSS backgrounds you can't get from plain CSS. No build step, no dependencies, no framework. Import a file and call it.

| Module | What it does |
| --- | --- |
| [**CubicGradient**](#cubicgradient) | Returns a `linear-gradient()` whose color progress follows a power curve, so fades look smooth instead of flat. |
| [**FireStorm**](#firestorm) | Paints blurred, tilted color strips behind any element for a flame, plasma or aurora backdrop. |

Live playgrounds: <https://proelectriccoder.pages.dev/ElectronCSS/>
Full documentation with demos: <https://proelectriccoder.pages.dev/ElectronCSS/Docs/>

Both files are ES modules and are served with `Access-Control-Allow-Origin: *`, so you can import them straight from another site or copy them into your own project.

```js
import { cubicGradient } from 'https://proelectriccoder.pages.dev/ElectronCSS/CubicGradient.js';
import { fireStorm } from 'https://proelectriccoder.pages.dev/ElectronCSS/FireStorm.js';
```

---

## CubicGradient

A normal `linear-gradient(red, blue)` moves between colors at a constant rate, which often looks abrupt where it starts or ends. CubicGradient mixes the two colors by `t ^ power` instead, where `t` is how far along the gradient you are (0 to 1), and writes the result out as a list of color stops.

```js
import { cubicGradient } from 'https://proelectriccoder.pages.dev/ElectronCSS/CubicGradient.js';

const fade = cubicGradient({
  direction: 'to bottom',
  start: '#1a2a6c',
  end: '#1a2a6c00',   // same color at zero alpha: a clean fade-out
  steps: 16,
  power: 3
});

element.style.background = fade;   // converts to a string by itself
const rule = `background: ${fade};`;
const css  = fade.css;             // an explicit string, when one is required
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `direction` | `"to right"` | Anything `linear-gradient()` accepts as its first argument: `"to bottom"`, `"135deg"`, `"to top left"`. It is copied into the output without being checked. |
| `start` | `"#000044"` | Color at 0%. Hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`), `rgb()` / `rgba()`, `hsl()` / `hsla()`, or in a browser a color name such as `"rebeccapurple"` or `"transparent"`. See [Colors](#colors). |
| `end` | `"#00000000"` | Color at 100%. Same formats. The default is fully transparent black. |
| `steps` | `32` | Minimum number of color stops in the result. See [How many stops you get](#how-many-stops-you-get). |
| `power` | `3` | The easing exponent. `1` is linear, above `1` starts slowly and speeds up, below `1` starts quickly and slows down. |

### Return value

`cubicGradient()` returns an object, not a string. It converts to the CSS string automatically wherever JavaScript expects a string (`element.style.background = result`, template literals, string concatenation).

| Property | Type | Description |
| --- | --- | --- |
| `css` | `string` | The full `linear-gradient(...)` string. `toString()` returns the same value. |
| `stops` | `Array<{ t, r, g, b, a }>` | The color stops. `t` is 0 to 1 (4 decimal places). `r`, `g`, `b` and `a` are integers from 0 to 255. Note that alpha is 0-255 here, not 0-1 as in CSS `rgba()`. |
| `totalCandidates` | `number` | How many evenly spaced points were evaluated before unneeded ones were dropped. |

Because `stops` holds plain numbers, you can reuse the same curve in other places: an SVG `<linearGradient>`, a canvas gradient, or a native view.

```js
const { stops } = cubicGradient({ start: '#000', end: '#fff', steps: 8, power: 2 });

const canvasGradient = ctx.createLinearGradient(0, 0, 0, 200);
for (const { t, r, g, b, a } of stops) {
  canvasGradient.addColorStop(t, `rgba(${r}, ${g}, ${b}, ${a / 255})`);
}
```

### How it works

1. **Sample.** The curve `color(t) = start + (end - start) * t^power` is evaluated at evenly spaced values of `t`. The spacing is `round(1020 / steps)` thousandths, so `steps: 32` evaluates 33 points. Each of the four channels (red, green, blue, alpha) is eased the same way.
2. **Prune.** A sampled point is dropped if every channel is within 0.5 of the straight line between its neighbours, because the browser's own linear interpolation would reproduce it anyway.
3. **Refill.** If fewer than `steps` stops remain, the algorithm repeatedly inserts a stop at the midpoint of the segment where the curve strays furthest from a straight line, until `steps` is reached. When all segments are equally straight (a linear gradient, or two identical colors), the widest segment is split, so the stops come out evenly spaced.
4. **Format.** Stops are rounded to integers and written as 8-digit hex colors with a percentage position, for example `#00003cdf 50.00%`.

The browser then blends linearly between the stops, so more stops means a closer match to the true curve.

### Colors

`start` and `end` can be written as:

| Format | Examples |
| --- | --- |
| Hex | `#f00`, `#f008`, `#ff0000`, `#ff000080` (the `#` is optional) |
| `rgb()` / `rgba()` | `rgb(255, 0, 0)`, `rgb(255 0 0 / 50%)`, `rgba(255, 0, 0, 0.5)`, `rgb(100%, 0%, 0%)` |
| `hsl()` / `hsla()` | `hsl(200, 90%, 50%)`, `hsl(200 90% 50% / .5)` |
| Color names | `rebeccapurple`, `gold`, `transparent` (**browser only**) |

Anything else, such as `oklch()`, `var(--x)`, `currentcolor` or a misspelled name, throws an error that names the option and the value, for example `CubicGradient: start "nope" is not a supported color`. A `power` that is not a number throws too. Color names are resolved with a canvas, so they work in a browser but not in Node; hex, `rgb()` and `hsl()` work everywhere.

### How many stops you get

`steps` is a minimum, not an exact count. The result has at least `steps` stops, and at least 2. It can have one more than `steps` when the sample spacing divides 1020 evenly (for example `steps: 4` gives 5 stops, `steps: 2` gives 3).

| Call | Stops |
| --- | --- |
| `cubicGradient({ steps: 1 })` | 2 |
| `cubicGradient({ steps: 4 })` | 5 |
| `cubicGradient({ steps: 32 })` | 32 |
| `cubicGradient({ steps: 500 })` | 500 |

Values above 1020 work and add stops by subdivision, but there is no visual benefit: browsers render 8-bit colors, so more than a few dozen stops is rarely distinguishable.

### Limits

- **Linear gradients only.** The output is always `linear-gradient(...)`. For radial or conic use, take the values from `stops` and build the gradient yourself.
- **`power: 1` is linear.** A linear gradient needs no easing, so plain CSS is shorter. CubicGradient still returns at least `steps` stops, evenly spaced.
- **`power: 0`** makes every point equal to `end` (since `t^0` is 1), so the result is a flat `end` color.
- **Transparent endpoints darken the middle.** All four channels are eased independently, so fading `#1a2a6c` to `#00000000` also drives red, green and blue toward black. To fade a color out cleanly, use the same RGB for both ends and change only the alpha, as in the example above.
- **The color is computed once.** There is nothing to update on resize. The browser handles scaling.

### Recipes

**Smooth bottom fade over an image** (text stays readable without a visible edge):

```js
caption.style.background = cubicGradient({
  direction: 'to top',
  start: '#000000cc',
  end: '#00000000',
  power: 2
});
```

**Page background that doesn't band as hard as plain CSS:**

```js
document.body.style.background = cubicGradient({
  direction: 'to bottom right',
  start: '#000000',
  end: '#004a6a',
  power: 2
});
```

**Reverse the easing.** Swap `start` and `end` and flip `direction`, or use a `power` below 1.

---

## FireStorm

FireStorm fills an element with randomized, tilted vertical (or horizontal) strips in a color range, blends them with `screen` and blurs the whole thing. The overall look is a flame, plasma or aurora backdrop. It is drawn once as a single SVG and does not animate, so it costs nothing per frame.

```js
import { fireStorm } from 'https://proelectriccoder.pages.dev/ElectronCSS/FireStorm.js';

const remove = fireStorm({
  target: '#hero',
  from: '#00e5ff',
  to: '#12004d',
  direction: 'to bottom right',
  steps: 16,
  chaos: 0.7,
  smoothing: 8,
  seed: 'hero'
});

remove();   // later: takes the background away and restores the element
```

With no arguments, `fireStorm()` covers the whole page with a fixed yellow-to-red background behind everything.

### Options

| Option | Default | Description |
| --- | --- | --- |
| `from` | `"#ff0"` | First color. Any CSS color: hex, named, `rgb()`, `hsl()`, `oklch()`, `var(--x)`, with or without alpha. `start` is an alias. |
| `to` | `"#f00"` | Second color. `end` is an alias. |
| `direction` | `"to right"` | The direction colors progress across the element, written as a CSS gradient direction. See [Direction](#direction). |
| `steps` | `8` | Number of strips. Rounded to a whole number, minimum 1. |
| `chaos` | `0.6` | How far strips tilt and overlap. `0` gives straight, evenly spaced strips. Tilt is up to ±10° × `chaos`. |
| `smoothing` | `12` | Blur radius in pixels. `0` gives hard edges. Negative values are treated as `0`. |
| `seed` | none | A string or number. The same seed always gives the same layout. See [Seeds](#seeds). |
| `target` | `"body"` | A selector string, a DOM element, or `"body"` / `document.body` for a full-page background. |

An invalid `from` or `to` throws `FireStorm: invalid color "..."`. A selector that matches nothing throws `FireStorm: target "..." not found`.

### Return value

`fireStorm()` returns a function. Calling it removes the background and restores the element's `position` and `isolation` styles to what they were. Calling it more than once, or after another `fireStorm()` call has replaced it, does nothing.

`fireStormLayout({ direction, steps, chaos, seed })` (also exported, v7.1.0) returns the strips without touching the page: an array of `{ points, mix }`, where `points` are the four corners in the 0 to 100 box the SVG uses and `mix` (0 to 1) is how far the strip's colour sits from `from` towards `to`. `fireStorm()` draws exactly this. Use it to draw the same layout elsewhere, such as on a server or a canvas.

### Direction

Strips run across the direction you give, and the colors progress along it. Only four axes are used, so diagonal values pick the nearest one:

| Direction | Strips are placed from... |
| --- | --- |
| `to right`, or `45deg < angle <= 135deg` | left to right (vertical strips) |
| `to left`, or `225deg < angle <= 315deg` | right to left |
| `to bottom`, `to bottom right`, `to bottom left`, or `135deg < angle <= 225deg` | top to bottom (horizontal bands) |
| `to top`, `to top right`, `to top left`, or `angle > 315deg` or `<= 45deg` | bottom to top |

Any corner keyword that includes `top` or `bottom` uses the vertical axis. The background gradient underneath the strips uses your exact `direction`, so a diagonal still shades diagonally. In practice the direction decides whether you get vertical strips or horizontal bands, and the angle of the shading; reversing it (`to left` instead of `to right`) gives a mirrored but equivalent look, because seeded colors run from `from` at both sides to `to` in the middle.

### Seeds

With a `seed`, the layout is deterministic: the same seed, steps and chaos always produce the same strip shapes, and the strip colors run from `from` at the two sides to `to` in the middle. Use a seed when you want the same look on every load, or when two elements should match.

Without a seed (or with an empty string), every call is random and each strip gets a random color between `from` and `to`. A seed of `0` counts as a seed.

### Where the background goes

- It is inserted as the **first child** of the target, with `position: absolute`, `z-index: -1`, `pointer-events: none` and `aria-hidden="true"`, and it never intercepts clicks or screen readers.
- If the target is `position: static`, FireStorm sets it to `relative`. It also sets `isolation: isolate` so the background stays inside the element instead of falling behind the page. Both are restored by the returned function.
- It follows the element's `border-radius` and clips to it.
- The blur is applied to a layer slightly larger than the element, so the edges stay solid instead of fading.
- The strips are percentages of the element, so the background resizes with it. There is no resize listener.
- With the `"body"` target, one fixed full-screen layer with `id="electroncss-firestorm"` is used. Calling `fireStorm()` again replaces it.

Calling `fireStorm()` again on the same target replaces the earlier background.

### Recipes

**Fade the background in or out** by animating the target's opacity. The wrapper sits inside the target, so fade a dedicated layer rather than the whole element:

```html
<div id="bg" style="position:fixed;inset:0;z-index:-1"></div>
<script type="module">
  import { fireStorm } from 'https://proelectriccoder.pages.dev/ElectronCSS/FireStorm.js';
  fireStorm({ target: '#bg', from: '#00e5ff', to: '#12004d', seed: 'page' });
  addEventListener('scroll', () => {
    bg.style.opacity = Math.max(0, 1 - scrollY / 600);
  }, { passive: true });
</script>
```

**React:**

```jsx
useEffect(() => {
  const remove = fireStorm({ target: ref.current, from: '#2b0a5e', to: '#ff2bd6', seed: 'card' });
  return remove;
}, []);
```

**Match your theme** by passing CSS variables: `from: 'var(--brand-dark)'`, `to: 'var(--brand)'`. The browser resolves them when it paints, so the background follows if the variable changes later (for example when you switch between light and dark themes). The variable must be defined on the target or one of its ancestors.

### Presets

| Name | Options |
| --- | --- |
| Inferno | `from: '#ffd000', to: '#e00000', steps: 14, chaos: 1, smoothing: 10` |
| Plasma | `from: '#00e5ff', to: '#12004d', direction: 'to bottom right', steps: 16, chaos: 0.7, smoothing: 8` |
| Aurora | `from: '#041b2d', to: '#00ff9d', steps: 10, chaos: 0.9, smoothing: 22` |
| Synthwave | `from: '#2b0a5e', to: '#ff2bd6', direction: 'to bottom', steps: 12, chaos: 0.5, smoothing: 6` |
| Shards | `from: '#0b1020', to: '#7aa2ff', steps: 22, chaos: 1.8, smoothing: 0` |
| Molten gold | `from: '#3a1c00', to: '#ffc94d', direction: 'to top', steps: 18, chaos: 0.8, smoothing: 5` |
| Toxic | `from: '#0a1f00', to: '#b6ff00', steps: 9, chaos: 2, smoothing: 3` |
| Ice | `from: '#e8fbff', to: '#2a7fd4', direction: 'to bottom', steps: 20, chaos: 0.6, smoothing: 4` |
| Ember smoke | `from: '#14080a', to: '#ff5a1f', direction: 'to top', steps: 7, chaos: 1.2, smoothing: 30` |

### Tips and limits

- **It is static.** There is no animation. To animate, change the opacity of the layer, or call `fireStorm()` with a new seed.
- **Strips only lighten.** Each strip is blended with `screen` against a gradient of your two colors that FireStorm draws underneath (not against the page), so the result is never darker than that gradient. For a dark mood, pick dark colors; a very dark `from` with a bright `to` gives the most contrast.
- **Cost grows with blur and area.** One blur is applied to the whole layer. A large `smoothing` on a full-screen layer is the most expensive setting; `smoothing: 0` is the cheapest. For big surfaces, prefer moderate values.
- **Share a look.** Each playground has **Copy share link**, which copies that playground only, as a short address such as `?fs=00e5ff-12004d-br-16-0.7-8-Plasma0` (FireStorm: from, to, direction, steps, chaos, smoothing, seed) or `?cg=001122-00eeff-32-10-b` (CubicGradient: start, end, steps, power, direction). Whoever opens it sees the same gradient. The address bar also follows the playground you are editing. Every field is checked, so a link cannot put anything else into the page; the older long JSON form still works. Pasted into a chat, the link shows a picture of the gradient: the page's preview image is swapped for `/api/gradient-image`, which draws it in plain JavaScript (FireStorm from `fireStormLayout`, CubicGradient from `cubicGradient`'s own stops; mean difference from the live render about 1 to 3 of 255). The picture is 400 by 210, small on purpose so it fits the free plan's CPU limit, and falls back to the normal preview if anything goes wrong.
- **No JavaScript at all?** The [playground](https://proelectriccoder.pages.dev/ElectronCSS/) has **Export as static CSS**: it turns the layout you are looking at into one CSS rule with an SVG background. The layout is frozen, the blur scales with the element's size, and colors are mixed for you, so it works without `color-mix()`. In my comparison it matched the live render closely (mean difference under 6 of 255), except that `to bottom right` uses a slightly different angle on non-square boxes.
- **Needs a browser.** It uses `document`, `CSS.supports` and the `color-mix()` CSS function, so it does not run in Node or during server-side rendering. Call it from `useEffect` / `onMounted` or after `DOMContentLoaded`. `color-mix()` is supported in Chrome and Edge 111+, Safari 16.2+ and Firefox 113+.
- **First-child side effect.** Because the background is inserted as the first child of the target, CSS such as `:first-child` selectors on the target's children will not match the element you expect.
- **Content sits above it.** Child elements stay on top unless you give them a negative `z-index` yourself.
- **Contrast.** Check text contrast against the brightest strips. A light text color plus a text shadow is the usual fix.

---

## Files

| File | Purpose |
| --- | --- |
| `CubicGradient.js` | The CubicGradient module. |
| `FireStorm.js` | The FireStorm module. |
| `index.html` | Live playgrounds and presets. |
| `Docs/index.html` | The full documentation page, with demos. |
| `LICENSE` | The MIT License. |

Released under the [MIT License](LICENSE).
