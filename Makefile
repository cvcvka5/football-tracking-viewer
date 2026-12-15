.PHONY: data serve test

data:
	python pipeline/build_plays.py

serve: data
	python -m http.server 8000 --directory web

test:
	python -m pytest -q
