from verify_mirror import compare


def test_compare_reports_missing_and_mismatch():
    assert compare({"make": 12469, "model": 32645}, {"make": 12000}) == [
        "mismatch: make expected 12469 got 12000", "missing: model"]


def test_compare_clean_is_empty():
    assert compare({"make": 12469}, {"make": 12469}) == []


def test_compare_reports_unexpected_table():
    assert compare({"make": 1}, {"make": 1, "extra": 5}) == ["unexpected: extra"]
