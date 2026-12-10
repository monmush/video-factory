import { useNavigate } from "@tanstack/react-router";
import { api } from "./api";
import { requestScene } from "./scene-request";

export function useWordsOnVideo(sessionId: string) {
  const navigate = useNavigate();
  const openScene = (scriptId: string, line: number) => {
    requestScene({ scriptId, line });
    void navigate({
      to: "/sessions/$sessionId/videos",
      params: { sessionId },
      search: { video: scriptId },
    });
  };
  const draftAndOpen = async (scriptId: string, line: number, text: string) => {
    await api.invoke("video:draft-words", { sessionId, scriptId, line, text });
    openScene(scriptId, line);
  };
  return { openScene, draftAndOpen };
}
