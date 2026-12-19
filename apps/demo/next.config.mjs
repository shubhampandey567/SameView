const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
export default { output: "export", ...(basePath ? { basePath } : {}), images: { unoptimized: true }, trailingSlash: true };
