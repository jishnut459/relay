/** @type {import('next').NextConfig} */
module.exports = {
  // The dev indicator covers the sidebar buttons. Errors still open the overlay.
  devIndicators: false,
  // The Docker runtime enables tracing during its build.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
};
