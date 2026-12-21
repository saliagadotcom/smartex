import tailwindcss from "@tailwindcss/vite";

export default {
  plugins: [tailwindcss()],
  optimizeDeps: { entries: ["index.html", "src/ui/preview.tsx"] },
};
