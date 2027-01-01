import vue from "@vitejs/plugin-vue";
import icons from "unplugin-icons/vite";

export default {
	root: ".",
	plugins: [
		vue(),
		icons({ compiler: "vue3" }),
	],
	build: {
		outDir: "../build/extension",
		emptyOutDir: true,
		// The extension itself, the effects in the menu of a token, and the admin page
		rolldownOptions: { input: ["index.html", "token-effects.html", "admin.html"] },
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
