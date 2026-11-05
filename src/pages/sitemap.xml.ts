import type { APIRoute } from "astro";

// Static page routes, including each slide in the presentation deck.
const pages = Object.keys(import.meta.glob("./**/*.astro")).map((path) =>
    path
        .replace(/^\.\//, "/")
        .replace(/\.astro$/, "")
        .replace(/\/index$/, "/"),
);

export const GET: APIRoute = ({ site }) =>
    new Response(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((path) => `<url><loc>${new URL(path === "/" ? path : path.replace(/\/$/, ""), site).href}</loc></url>`).join("")}</urlset>`,
        { headers: { "Content-Type": "application/xml" } },
    );
