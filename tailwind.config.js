/** Design tokens live as CSS variables in static/src/app.css; Tailwind maps to them. */
module.exports = {
  content: ["./templates/**/*.html", "./apps/**/templates/**/*.html", "./static/js/**/*.js", "./apps/core/templatetags/ui.py", "./apps/panel/*.py"],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        raised: "rgb(var(--raised) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        muted: "rgb(var(--muted) / <alpha-value>)",
        neon: "rgb(var(--neon) / <alpha-value>)",
        "neon-ink": "rgb(var(--neon-ink) / <alpha-value>)",
        ok: "rgb(var(--ok) / <alpha-value>)",
        bad: "rgb(var(--bad) / <alpha-value>)",
        warn: "rgb(var(--warn) / <alpha-value>)",
        info: "rgb(var(--info) / <alpha-value>)",
        forest: "rgb(var(--forest) / <alpha-value>)",
        lime: "rgb(var(--lime) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["Manrope", "system-ui", "sans-serif"],
        display: ["Sora", "Manrope", "system-ui", "sans-serif"],
        bn: ["'Hind Siliguri'", "Manrope", "sans-serif"],
      },
      borderRadius: { xl: "14px", "2xl": "20px", "3xl": "28px" },
      boxShadow: {
        card: "0 1px 2px rgb(15 35 25 / 0.05), 0 10px 28px -14px rgb(15 35 25 / 0.22)",
        glow: "0 8px 22px -8px rgb(var(--neon) / 0.55)",
      },
      keyframes: {
        "sheet-up": { from: { transform: "translateY(100%)" }, to: { transform: "translateY(0)" } },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        rise: { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "translateY(0)" } },
      },
      animation: { "sheet-up": "sheet-up 260ms cubic-bezier(.2,.8,.2,1)", "fade-in": "fade-in 200ms ease-out", rise: "rise 360ms cubic-bezier(.2,.8,.2,1) both" },
    },
  },
  plugins: [],
};
