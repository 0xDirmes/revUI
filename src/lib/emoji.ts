// GitHub's :shortcode: emoji, from GitHub's own list (gemoji), so the preview
// shows what GitHub will render. Unknown codes stay as typed, like on GitHub.
import { nameToEmoji } from "gemoji";

export function emojify(text: string): string {
  return text.replace(/:([a-z0-9_+-]+):/g, (m, name: string) => nameToEmoji[name] ?? m);
}
