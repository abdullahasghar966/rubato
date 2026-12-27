# Rubato

Perform a motion by hand. Ship it as an easing curve.

**[rubato-iota.vercel.app](https://rubato-iota.vercel.app)**

Easing curves are usually guessed at with bezier handles. Rubato starts from the hand instead: drag a sheet across the stage the way you want it to move, and that gesture becomes a curve you can look at, adjust, try on real interface pieces and copy as code.

![The stage, showing one take from the front](og.jpg)

## What it does

- **Records** every pointer reading, including the ones between frames. Let go mid-flight and a spring catches the sheet at the speed you threw it.
- **Shows** the take as a stack of coloured film in 3D. Face-on, you see the motion. Turn it, and the same object becomes its own easing graph.
- **Cleans up** by blending your hand towards the spring that best explains it. Blue is your hand, red is the result, and where they agree the inks go black.
- **Tests** it on six interface pieces that share one timeline, so they can be played, scrubbed, or compared with CSS `ease`.
- **Exports** CSS `linear()`, `cubic-bezier()`, Motion, SwiftUI, Jetpack Compose and Figma, and states how far each one strays from the take.

It works with a mouse, a finger or a keyboard: focus the sheet, hold `→` to push, `←` to wind up.

## Run it

There is nothing to install and nothing to build. You need Node 20 or later.

```sh
npm start    # http://localhost:4173
npm test
```

## How it works

| Part | Where | Idea |
| --- | --- | --- |
| Smoothing | `js/core/shape.js` | Local quadratic regression, which removes jitter without flattening overshoot |
| Spring fitting | `js/core/fit.js` | Nelder–Mead over frequency, damping and delay |
| Exaggerate | `js/core/shape.js` | The cartoon animation filter (Wang et al., SIGGRAPH 2006) |
| `linear()` stops | `js/core/fit.js` | Ramer–Douglas–Peucker, within 0.4% of the distance |
| Film | `js/gl/shaders.js` | Exact ray length through each rounded slab, summed in any order, then coloured with the Beer–Lambert law |
| Headline | `js/ui/headline.js` | Each letter is as wide as the sheet was fast when it passed, using the typeface's width axis |
| Starter takes | `js/core/takes.js` | Synthesised from lognormal speed bursts, a standard model of arm movement |

No libraries. WebGL 2 with a flat canvas fallback, light and dark themes, and `prefers-reduced-motion` respected. The typeface is [Science Gothic](https://fonts.google.com/specimen/Science+Gothic), loaded from Google Fonts.

Designed and built by [Abdullah Asghar](https://github.com/abdullahasghar966).
