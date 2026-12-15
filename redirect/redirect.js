"use strict";
/* Updates was called Settings (cockpit-settings) before 0.12.0. This page has no menu entry; it only
   sends old links and bookmarks to the same page of Updates (cockpit-updates). */
const page = (window.location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "");
const target = `/cockpit-updates${page === "index" ? "" : `/${page}`}`;
document.addEventListener("DOMContentLoaded", () => {
    const link = document.getElementById("moved");
    if (link) link.href = target;
    try { cockpit.jump(target) } catch (_) { window.location.href = target }
});
