package emergency

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNormalize(t *testing.T) {
	t.Run("trims, collapses spaces, defaults the category", func(t *testing.T) {
		in := Input{Name: "  Mirpur Model Thana ", Phone: " 02-9001234  ", Notes: " OC desk "}
		assert.Empty(t, normalize(&in))
		assert.Equal(t, "Mirpur Model Thana", in.Name)
		assert.Equal(t, "02-9001234", in.Phone)
		assert.Equal(t, "other", in.Category)
		assert.Equal(t, "OC desk", in.Notes)

		in = Input{Name: "x", Phone: "+880  1711   000000", Category: "police"}
		assert.Empty(t, normalize(&in))
		assert.Equal(t, "+880 1711 000000", in.Phone)
	})

	t.Run("phone numbers", func(t *testing.T) {
		for _, ok := range []string{"999", "1098", "01711000000", "+8801711000000", "02-9555555", "+880 2 9555555"} {
			in := Input{Name: "x", Phone: ok}
			assert.Empty(t, normalize(&in), ok)
		}
		for _, bad := range []string{"", "99", "abc", "01711-", "-999", "++999", "0171 1000 0000 0000", "999 ext 2", "+"} {
			in := Input{Name: "x", Phone: bad}
			assert.Contains(t, normalize(&in), "phone", bad)
		}
	})

	t.Run("required, lengths and category", func(t *testing.T) {
		in := Input{Name: " ", Phone: "999", Category: "pizza", NameBn: strings.Repeat("ক", 101), Notes: strings.Repeat("x", 301)}
		d := normalize(&in)
		assert.Contains(t, d, "name")
		assert.Contains(t, d, "name_bn")
		assert.Contains(t, d, "category")
		assert.Contains(t, d, "notes")

		in = Input{Name: strings.Repeat("ন", 100), Phone: "999", Category: "hospital"}
		assert.Empty(t, normalize(&in), "100 Bangla letters are fine (runes, not bytes)")
	})

	t.Run("the built-in national numbers pass the same rules", func(t *testing.T) {
		for _, n := range National {
			in := Input{Name: n.Name, NameBn: n.NameBn, Phone: n.Phone, Category: n.Category, Notes: n.Notes}
			assert.Empty(t, normalize(&in), n.Phone)
		}
	})
}
