import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import create_pr


REPO_DIR = Path(__file__).resolve().parents[1]
TEMPLATE = (REPO_DIR / ".github/pull_request_template.md").read_text(encoding="utf-8")


class CreatePRTests(unittest.TestCase):
    def test_infers_base_and_title_prefix_from_branch(self):
        self.assertEqual(create_pr.infer_base("feature/scene-navigation"), "develop")
        self.assertEqual(create_pr.infer_base("hotfix/save-error"), "main")
        self.assertEqual(create_pr.infer_base("develop"), "main")
        self.assertEqual(create_pr.infer_base("main"), "develop")
        self.assertEqual(create_pr.infer_title_prefix("feature/scene-navigation"), "feat: ")
        self.assertEqual(create_pr.infer_title_prefix("hotfix/save-error"), "fix: ")

    def test_rejects_unsupported_branch(self):
        with self.assertRaises(create_pr.PRScriptError):
            create_pr.infer_base("feature/Bad_Name")

    def test_draft_flag_defaults_to_configuration(self):
        parser = create_pr.build_parser()
        self.assertIsNone(parser.parse_args(["--title", "Example"]).draft)
        self.assertFalse(
            parser.parse_args(["--title", "Example", "--no-draft"]).draft
        )

    def test_renders_template_without_dropping_comments_or_checklist(self):
        body = create_pr.render_template(
            TEMPLATE,
            summary="Add a scene navigation panel.",
            issues=[123],
            changes=["List scenes in the chapter explorer."],
            test_results=["pnpm build — passed"],
            docs_status="updated",
        )

        self.assertIn("<!-- What changed and why? -->", body)
        self.assertIn("Closes #123", body)
        self.assertIn("- List scenes in the chapter explorer.", body)
        self.assertIn(
            "- List scenes in the chapter explorer.\n\n## Testing",
            body,
        )
        self.assertIn("- pnpm build — passed", body)
        self.assertIn("- [x] Documentation updated where needed", body)
        self.assertIn("- [ ] No documentation changes needed", body)
        self.assertEqual(
            [line[3:] for line in body.splitlines() if line.startswith("## ")],
            create_pr.TEMPLATE_HEADINGS,
        )

    def test_rejects_unfilled_template(self):
        with self.assertRaises(create_pr.PRScriptError):
            create_pr.validate_body(TEMPLATE)

    def test_validates_branch_target_and_issue_reference(self):
        body = create_pr.render_template(
            TEMPLATE,
            summary="Fix saving.",
            issues=[42],
            changes=["Preserve the unsaved draft."],
            test_results=["pnpm test:ui — passed"],
            docs_status="none",
        )

        create_pr.validate_branch("feature/save-fix", "develop", body)
        with self.assertRaises(create_pr.PRScriptError):
            create_pr.validate_branch("feature/save-fix", "main", body)

        without_issue = create_pr.render_template(
            TEMPLATE,
            summary="Update the writer guide.",
            issues=[],
            changes=["Clarify the save workflow."],
            test_results=["Not run: documentation-only change."],
            docs_status="updated",
        )
        with self.assertRaises(create_pr.PRScriptError):
            create_pr.validate_branch("feature/save-fix", "develop", without_issue)

    def test_reads_env_values_with_spaces_and_equals(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / ".pr.env"
            path.write_text(
                'PR_TITLE_PREFIX="feat: "\nPR_DEFAULT_PROJECT=Project=Name\n',
                encoding="utf-8",
            )
            self.assertEqual(
                create_pr.parse_env_file(path),
                {
                    "PR_TITLE_PREFIX": "feat: ",
                    "PR_DEFAULT_PROJECT": "Project=Name",
                },
            )


if __name__ == "__main__":
    unittest.main()
