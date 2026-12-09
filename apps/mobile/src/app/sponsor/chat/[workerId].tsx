import { useLocalSearchParams } from "expo-router";
import { Chat } from "../../../components/chat";

export default function SponsorChat() {
  const { workerId } = useLocalSearchParams<{ workerId: string }>();
  return <Chat key={workerId} path={`/v1/chat/workers/${workerId}/messages`} />;
}
