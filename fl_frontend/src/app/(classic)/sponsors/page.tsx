import { KONTAKT_MAILTO } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { SPONSORS } from "@/features/meta/constants";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { Door } from "@/kit/Doors";
import { Link } from "@/kit/Link";
import { SponsorTiles } from "@/kit/TileGrid";
import { pageMetadata } from "@/shared/utils/metadata";

export const metadata = pageMetadata(ROUTES.sponsors, { description: SERVER_COPY.description.sponsors });

export default function SponsorsPage() {
  const words = SERVER_COPY.landing;
  return (
    <ClassicPage width="form">
      <PageHead title={COPY.page.sponsors} />
      <SponsorTiles sponsors={SPONSORS} />
      <Door
        title={words.doors.support}
        level={2}
        act={
          <Link
            href={KONTAKT_MAILTO}
            placement="button"
            look="secondary"
            leadingIcon="email"
            label={words.contact.email}
          />
        }
      />
    </ClassicPage>
  );
}
