package usertext

import "fmt"

// Members is a number of people with its word («1 учасник», «3 учасники», «5 учасників»).
func Members(n int32) string {
	word := "учасників"
	switch {
	case n%10 == 1 && n%100 != 11:
		word = "учасник"
	case n%10 >= 2 && n%10 <= 4 && (n%100 < 12 || n%100 > 14):
		word = "учасники"
	}
	return fmt.Sprintf("%d %s", n, word)
}
