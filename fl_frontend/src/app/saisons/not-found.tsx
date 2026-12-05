import { SERVER_COPY } from "@/core/serverCopy";
import { TO_HOME } from "@/kit/StatusCard";
import { StatusPage } from "@/kit/StatusPage";

export default function SaisonsNotFound() {
  return (
    <StatusPage
      scope="saison"
      title={SERVER_COPY.notFound}
      card={{ tone: "info", next: TO_HOME }}
    />
  );
}
