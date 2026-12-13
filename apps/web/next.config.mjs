/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  experimental: {
    // pg 走 Node 运行时,不参与 webpack 打包
    serverComponentsExternalPackages: ['pg'],
  },
};

export default nextConfig;
