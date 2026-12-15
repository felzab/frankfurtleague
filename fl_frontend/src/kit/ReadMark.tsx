import { PicturePress } from "./PictureViewer";
import { markLook, MarkRow, PupilDisc, PupilName } from "./Pitch";

import type { ViewedPicture } from "./PictureViewer";
import type { PupilFace } from "./Pitch";

/** A mark as a visitor reads it, the pupil's photo in the circle in the number's place, which a press opens in the viewer. */
export type ReadFace = Omit<PupilFace, "ground"> & { photo?: ViewedPicture };

/** A visitor's mark, its photo pressed to view, its name on up to two lines, as no list names the pupil in whole. */
export function ReadMark({ ground, face: { photo, ...pupil } }: { ground: "pitch" | "card"; face: ReadFace }) {
  const disc = (
    <PupilDisc
      {...pupil}
      ground={ground}
      photo={photo?.id}
    />
  );
  return (
    <span className={markLook({ ground })}>
      {photo === undefined ? (
        disc
      ) : (
        <PicturePress
          kind="spieler"
          picture={photo}>
          {disc}
        </PicturePress>
      )}
      <PupilName
        {...pupil}
        ground={ground}
        wraps
      />
    </span>
  );
}

/** A visitor's wrapping row of marks under a card's subhead, as a line-up's bench. */
export function ReadMarkRow({ faces }: { faces: ReadonlyArray<ReadFace> }) {
  return (
    <MarkRow
      read
      // A visitor's marks carry no id, and the row never reorders.
      marks={faces.map((read, place) => [
        place,
        <ReadMark
          key={place}
          ground="card"
          face={read}
        />,
      ])}
    />
  );
}
