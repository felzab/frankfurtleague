from app.api.teams.schemas import FLAustrittPayload


def test_a_payload_refuses_spaces_alone_where_its_field_has_a_floor(assert_rejects):
    """`min_length` counts characters, so without the payload base's strip spaces alone are stored and served as empty."""

    body = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": "2026-03-01", "version": 0}

    # The body parses as it stands, or a mistyped key would be refused under the field's own name.
    FLAustrittPayload.model_validate(body)
    assert_rejects(FLAustrittPayload, {**body, "reason": "   "}, "reason")
