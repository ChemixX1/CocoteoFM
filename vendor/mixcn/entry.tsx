import { createRoot } from "react-dom/client";
import { DjStation } from "./components/dj/dj-station";
import { radio } from "./radio";
import "./mixcn.css";

window.cocoteoMixer = radio;
createRoot(document.getElementById("root")!).render(<DjStation />);
