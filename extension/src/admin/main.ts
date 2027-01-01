/* The admin page. It runs outside of Owlbear, so it can't use anything which needs a room. */
import { createApp } from "vue";
import AdminPage from "./AdminPage.vue";
import "../style.css";
import "./admin.css";

createApp(AdminPage).mount("#app");
