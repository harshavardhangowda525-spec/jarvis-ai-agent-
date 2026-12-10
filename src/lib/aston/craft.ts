/** Every ASTON website: modern textures + advanced motion graphics (used in the brief and in the code prompt). */
export const MODERN_CRAFT = `VISUAL DIRECTION — MODERN TEXTURES (non-negotiable)
- Depth, not flat colour: layered mesh / radial / conic gradients in the brand palette behind hero and key sections; soft glows that sit behind headlines.
- Film-grain noise over the whole page: an inline SVG feTurbulence filter as a fixed, pointer-events:none overlay (opacity 0.04–0.08, mix-blend-mode overlay/soft-light).
- Surface textures: subtle dot or line grids (CSS repeating gradients / background-size), fine diagonal hatching on accent panels, masked fades (mask-image) so patterns dissolve at the edges.
- Glass: frosted cards (backdrop-filter: blur + saturate, 1px translucent border, inner highlight), used for nav, pricing and feature cards.
- Light and edges: animated gradient borders (conic-gradient + @property angle), soft layered shadows, a gentle spotlight that follows the cursor on cards.
- Typography as the hero: an oversized display face (clamp up to ~8–10vw), tight tracking, mixed weights / italics for emphasis, gradient or outlined text on one key word.
- Bento-grid layouts, generous whitespace, asymmetric compositions, large rounded radii (20–32px), pill buttons with a sheen.

MOTION GRAPHICS — ADVANCED, SMOOTH, VANILLA JS (no libraries)
- Hero entrance: split-text headline (each word/line rises and un-blurs with a stagger), background gradient slowly drifting, floating decorative shapes.
- Scroll: staggered reveal of every section ([data-reveal] + IntersectionObserver), parallax layers (requestAnimationFrame + translate3d, scroll-linked), a sticky "scrollytelling" section where content changes as you scroll, an animated progress bar at the top.
- Interaction: magnetic buttons (follow the pointer a few px), 3D tilt on cards (perspective + rotateX/Y), cursor glow on dark sections, hover underline wipes on links, image zoom/reveal masks (clip-path) on hover.
- Numbers and lines: count-up stats when visible, SVG line/path drawing (stroke-dashoffset) for icons and dividers, an infinite marquee of services / clients / reviews.
- Page feel: smooth fade/slide transition between pages (never blocking navigation), a polished mobile menu animation (staggered links).
- Performance and care: animate only transform/opacity/filter, will-change sparingly, 60fps, no layout thrash; everything disabled under prefers-reduced-motion (content shown immediately); content visible without JavaScript.`;

