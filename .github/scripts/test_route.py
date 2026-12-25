import unittest

from route import PARTS, route


class RouteTest(unittest.TestCase):
    def test_one_part(self):
        self.assertEqual(route(["backend/cmd/daemon/main.go"]), ["backend"])
        self.assertEqual(route(["id/src/app/page.tsx", "id/package-lock.json"]), ["id"])

    def test_several(self):
        self.assertEqual(route(["event/src/a.ts", "backend/go.mod"]), ["backend", "event"])

    def test_everything(self):
        for path in (".github/workflows/check.yml", "mise.toml", "scripts/dev.sh", "new-thing/x", "backend/error-catalog/errors.en.json"):
            self.assertEqual(route([path]), PARTS, path)

    def test_docs(self):
        self.assertEqual(route(["README.md", "backend/docs/x.txt", "id/LICENSE", ".gitignore", ""]), [])


if __name__ == "__main__":
    unittest.main()
