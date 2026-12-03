"""Which choices an account press's journal line names as withdrawn, since a restore replaying a kept one takes a consent back."""

from app.api.account.services import withdrawal_line


class TestTheJournalNamesWhatThePressWithdrew:
    def test_it_names_the_choice_moved_off_a_grant_and_never_the_grant_kept_beside_it(self):
        assert withdrawal_line(blocks=[{"scope": "kader_public", "media": True}], chosen={"scope": "kader_public", "media": False}) == (
            "media",
        )
