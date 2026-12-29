/** @type {import('next').NextConfig} */
module.exports = {
  // The dev indicator covers the sidebar buttons. Errors still open the overlay.
  devIndicators: false,
  // The browser moves between a screen's items by itself, so the server must
  // see one page: a different one makes Next.js reload the screen on Back.
  rewrites: async () => [
    {
      source: "/w/:workspace/inbox/:conversation",
      destination: "/w/:workspace/inbox",
    },
    {
      source: "/w/:workspace/templates/:template/:action(edit)?",
      destination: "/w/:workspace/templates",
    },
  ],
  // The Docker runtime enables tracing during its build.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
};
