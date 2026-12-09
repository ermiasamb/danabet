import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#07090F",
        surface: "#0E131F",
        panel: "#131A29",
        gold: "#F5B82E",
        emerald: "#10B981",
      },
    },
  },
  plugins: [],
};
export default config;
