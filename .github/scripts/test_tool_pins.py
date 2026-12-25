"""The tool versions of mise.toml are the ones the images are built with.

Dependabot updates the image tags of the Dockerfiles and knows nothing about mise.toml, so without this check the tests run on one Node or Go and
the image is built with another. A pull request that moves an image moves the pin with it.
"""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
SITES = ("id", "admin", "exercises", "event")


def found(path, pattern):
    values = re.findall(pattern, (ROOT / path).read_text(encoding="utf-8"), re.M)
    if not values:
        raise AssertionError(f"{path}: nothing matches {pattern}")
    return set(values)


class ToolPins(unittest.TestCase):
    def test_node_of_every_site_is_the_node_of_its_image(self):
        for site in SITES:
            with self.subTest(site):
                self.assertEqual(found(f"{site}/mise.toml", r'^node = "([\d.]+)"'),
                                 found(f"{site}/deploy/Dockerfile", r"^FROM .*/node:([\d.]+)-"))

    def test_go_of_the_backend_is_the_go_of_its_image_and_its_module(self):
        pin = found("backend/mise.toml", r'^go = "([\d.]+)"')
        self.assertEqual(pin, found("backend/Dockerfile", r"^FROM .*/golang:([\d.]+)-"))
        self.assertEqual(pin, found("backend/go.mod", r"^toolchain go([\d.]+)$"))


if __name__ == "__main__":
    unittest.main()
