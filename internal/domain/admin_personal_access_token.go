package domain

import "time"

// AdminPersonalAccessToken contains token metadata, never the bearer secret.
type AdminPersonalAccessToken struct {
	ID              string     `bson:"_id" json:"id"`
	UserID          string     `bson:"userId" json:"-"`
	Name            string     `bson:"name" json:"name"`
	Description     *string    `bson:"description,omitempty" json:"description,omitempty"`
	Slot            *int       `bson:"slot,omitempty" json:"-"`
	TokenHash       string     `bson:"tokenHash" json:"-"`
	PasswordVersion int64      `bson:"passwordVersion" json:"-"`
	Scopes          []string   `bson:"scopes" json:"scopes"`
	CreatedAt       time.Time  `bson:"createdAt" json:"createdAt"`
	ExpiresAt       *time.Time `bson:"expiresAt,omitempty" json:"expiresAt,omitempty"`
	LastUsedAt      *time.Time `bson:"lastUsedAt,omitempty" json:"lastUsedAt,omitempty"`
	RevokedAt       *time.Time `bson:"revokedAt,omitempty" json:"revokedAt,omitempty"`
}
