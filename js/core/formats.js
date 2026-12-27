import { fitSpring, fitBezier, bezierCurve, toStops, stopsCurve, springCurve } from './fit.js';
import { Curve, distance } from './curve.js';
import { toPhysical } from './spring.js';

const n = (x, d = 2) => String(+x.toFixed(d));

/** One curve, written the way each platform wants it, with how far it strays. */
export function formats(curve) {
  const T = curve.duration, ms = Math.round(T * 1000);
  const stops = toStops(curve, 0.004);
  const list = stops.map(({ x, p }, i) => (i === 0 || i === stops.length - 1 ? n(p, 3) : `${n(p, 3)} ${n(x * 100, 1)}%`));
  const rows = [];
  for (let i = 0; i < list.length; i += 4) rows.push(`    ${list.slice(i, i + 4).join(', ')}`);
  const bezier = fitBezier(curve).map((v) => +v.toFixed(3));
  const spring = fitSpring(curve);
  const { stiffness, damping } = toPhysical(spring);
  const wait = spring.delay > 0.012 ? spring.delay : 0;
  // Exported values start when they start, whatever the take did before.
  const exact = new Curve(curve.samples, T);
  const stray = (c) => distance(c, exact).worst;
  const springStray = stray(springCurve(spring, wait));
  const bezierStray = stray(bezierCurve(bezier, T));

  return [
    {
      id: 'css', name: 'CSS linear()', stray: stray(stopsCurve(stops, T)),
      note: `${stops.length} stops. Holds any motion, overshoot and all.`,
      code: `:root {\n  --take: ${ms}ms linear(\n${rows.join(',\n')}\n  );\n}\n\n.sheet {\n  transition: transform var(--take);\n}`,
    },
    {
      id: 'bezier', name: 'CSS cubic-bezier()', stray: bezierStray,
      note: 'Four numbers. It can overshoot once, but never bounce.',
      code: `.sheet {\n  transition: transform ${ms}ms\n    cubic-bezier(${bezier.join(', ')});\n}`,
    },
    {
      id: 'motion', name: 'Motion for React', stray: springStray,
      note: 'A real spring, so it can be interrupted mid-flight.',
      code: `<motion.div\n  animate={{ x: 240 }}\n  transition={{\n    type: "spring",\n    stiffness: ${n(stiffness, 1)},\n    damping: ${n(damping, 1)},\n    mass: 1,${wait ? `\n    delay: ${n(wait, 3)},` : ''}\n  }}\n/>`,
    },
    {
      id: 'swift', name: 'SwiftUI', stray: springStray,
      note: 'The same spring, for iOS and macOS.',
      code: `withAnimation(\n  .interpolatingSpring(\n    mass: 1,\n    stiffness: ${n(stiffness, 1)},\n    damping: ${n(damping, 1)}\n  )${wait ? `\n  .delay(${n(wait, 3)})` : ''}\n) {\n  isOpen = true\n}`,
    },
    {
      id: 'compose', name: 'Jetpack Compose', stray: springStray,
      note: wait ? 'Compose springs take no delay, so a coroutine waits first.' : 'The same spring, for Android.',
      code: `val offset = remember { Animatable(0f) }\n\nLaunchedEffect(open) {${wait ? `\n  delay(${Math.round(wait * 1000)})` : ''}\n  offset.animateTo(\n    targetValue = if (open) 1f else 0f,\n    animationSpec = spring(\n      dampingRatio = ${n(spring.zeta, 3)}f,\n      stiffness = ${n(stiffness, 1)}f\n    )\n  )\n}`,
    },
    {
      id: 'figma', name: 'Figma', stray: springStray,
      note: 'Smart animate, then Custom spring.',
      code: `Animation   Custom spring\nMass        1\nStiffness   ${n(stiffness, 1)}\nDamping     ${n(damping, 1)}${wait ? `\nDelay       ${Math.round(wait * 1000)} ms` : ''}`,
    },
  ];
}
