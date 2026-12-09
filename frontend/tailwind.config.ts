import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#090B10",
        surface: "#121620",
        card: "#181E2C",
        gold: "#F5B82E",
        emerald: "#10B981",
      },
    },
  },
  plugins: [],
};
export default config;
