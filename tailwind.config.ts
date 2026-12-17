import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"] },
      colors: {
        ink: { DEFAULT: "#0f172a", soft: "#475569", faint: "#94a3b8" },
        sf: "#0d9488", mf: "#7c3aed", bb: "#ea580c",
      },
    },
  },
  plugins: [],
} satisfies Config;
