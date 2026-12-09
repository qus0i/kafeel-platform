import { Chat } from "../../components/chat";

export default function WorkerChat() {
  return <Chat path="/v1/chat/mine/messages" />;
}
