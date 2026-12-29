package support

import (
	"math"
	"strconv"
	"strings"
)

// locationHeader is a header that shows a map. The template only says that
// there is one; every send names the place.
const locationHeader = "LOCATION"

// The extra values that name the place.
const (
	placeName     = "location.name"
	placeAddress  = "location.address"
	placePosition = "location.position"
)

var placeFields = []string{placeName, placeAddress, placePosition}

// maxTemplateValues only bounds a request. Meta states no limit on variables,
// and a message of 1024 characters holds fewer than this.
const maxTemplateValues = 256

// mapPosition reads "9.9312, 76.2673", the way Google Maps copies a place.
func mapPosition(value string) (latitude, longitude string, ok bool) {
	latitude, longitude, ok = strings.Cut(value, ",")
	latitude, longitude = strings.TrimSpace(latitude), strings.TrimSpace(longitude)
	return latitude, longitude, ok && degrees(latitude, 90) && degrees(longitude, 180)
}

func degrees(value string, most float64) bool {
	if strings.Trim(value, "-.0123456789") != "" {
		return false
	}
	number, err := strconv.ParseFloat(value, 64)
	return err == nil && math.Abs(number) <= most
}
