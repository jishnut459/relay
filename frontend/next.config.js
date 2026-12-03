/** @type {import('next').NextConfig} */
module.exports = {
  // The Docker runtime enables tracing during its build.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
};
