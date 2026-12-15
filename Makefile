.PHONY: data serve test e2e

data:
	python pipeline/build_all.py

serve: data
	python -m http.server 8000 --directory web

test:
	python -m pytest -q --ignore=tests/e2e

e2e: data
	python -m pytest -q tests/e2e

docs: data
	python pipeline/make_docs.py
