import vue from "@vitejs/plugin-vue";

export default {
	root: ".",
	plugins: [
		vue(),
	],
	build: {
		outDir: "../build/extension",
		emptyOutDir: true,
	},
	server: {
		// Vite only allows localhost origins by default, but Owlbear loads the manifest and images cross-origin
		cors: {
			origin: [/^https:\/\/(www\.)?owlbear\.rodeo$/, /^http:\/\/localhost(:\d+)?$/],
		},
		proxy: {
			"/api": "http://localhost:3000"
		}
	}
};
