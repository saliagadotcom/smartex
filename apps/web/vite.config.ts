import tailwindcss from "@tailwindcss/vite";

export default {
  plugins: [tailwindcss()],
  optimizeDeps: { entries: ["index.html", "simulator.html", "src/*/preview.tsx"] },
};
