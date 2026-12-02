from types import SimpleNamespace

from app.api.routes.message_drafts import generate_content


def test_generated_linkedin_draft_uses_reviewed_context() -> None:
    user = SimpleNamespace(
        email="student@example.com",
        profile=SimpleNamespace(school="State University", major="Computer Science"),
    )
    contact = SimpleNamespace(
        name="Taylor Recruiter",
        company_name="Acme Labs",
        relationship_reason="University alumni",
    )
    opportunity = SimpleNamespace(title="Software Engineer Intern", company_name="Acme Labs")

    subject, body = generate_content("linkedin", user, contact, opportunity)

    assert subject is None
    assert "Taylor Recruiter" in body
    assert "State University" in body
    assert "Software Engineer Intern" in body
    assert "university connection" in body.lower()
    assert "review" not in body.lower()
    assert "captured" not in body.lower()
    assert "student@example.com" not in body


def test_generated_draft_names_a_verified_shared_school() -> None:
    user = SimpleNamespace(
        email="student@example.com",
        profile=SimpleNamespace(school="Cal Poly Pomona", major="Computer Science"),
    )
    contact = SimpleNamespace(
        name="Taylor Engineer",
        company_name="Intropic",
        school="Cal Poly Pomona",
        relationship_reason="Verified public profile and school connection",
    )
    opportunity = SimpleNamespace(title="Software Engineer", company_name="Intropic")

    _, body = generate_content("linkedin", user, contact, opportunity)

    assert "We both attended Cal Poly Pomona." in body
