package server

import "testing"

func TestQuery(t *testing.T) {
	cases := []struct {
		q, text string
		want    bool
	}{
		{"fire bolt", "Fire Bolt: you hurl a mote of fire", true},
		{"bolt fire", "Fire Bolt", true},      // order doesn't matter
		{"fire ice", "Fire Bolt", false},      // every word must match
		{"Fire", "fire bolt", false},          // smart case
		{"fire", "FIRE BOLT", true},           // lowercase is case-insensitive
		{`/\dd\d+/`, "deals 2d10 fire", true}, // regex
		{`/\D+d6/`, "1d6", false},             // \D isn't a capital: still case-insensitive, and no match
		{"a.b", "axb", false},                 // plain words are literal
	}
	for _, c := range cases {
		q, err := ParseQuery(c.q)
		if err != nil {
			t.Fatalf("%q: %v", c.q, err)
		}
		if got := q.Match(c.text); got != c.want {
			t.Errorf("%q in %q = %v, want %v", c.q, c.text, got, c.want)
		}
	}
	if q, _ := ParseQuery("  "); q != nil {
		t.Error("empty search should parse to nil")
	}
	if _, err := ParseQuery("/(unclosed/"); err == nil {
		t.Error("bad regex should be an error")
	}
	q, _ := ParseQuery("mote")
	if got := q.Snippet("First line.\nYou hurl a mote of fire at a creature.\nLast.", 30); got != "You hurl a mote of fire at a c…" {
		t.Errorf("Snippet = %q", got)
	}
}
