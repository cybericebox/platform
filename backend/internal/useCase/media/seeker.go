package media

import (
	"context"
	"errors"
	"io"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// OpenFileSeek gives a seekable stream of a stored file, for answers that serve byte ranges (a film in a page). One
// read opens one range of the store from the position to the end and streams it, so a viewer holds no buffer of the
// file however long it is. No owner check: callers check the file's owner first. The caller closes it.
func (u *MediaUseCase) OpenFileSeek(ctx context.Context, id uuid.UUID) (io.ReadSeekCloser, mediaModel.File, error) {
	if !u.storageConfigured {
		return nil, mediaModel.File{}, model.ErrPlatform.WithMessage("File storage is not configured").Err()
	}
	f, err := u.GetFile(ctx, id)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	o, err := u.objectOf(ctx, f)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	open := u.rangeOpener(o)
	return &seekStream{size: o.size, open: func(offset int64) (io.ReadCloser, error) {
		return open(ctx, offset, o.size-offset)
	}}, f, nil
}

type seekStream struct {
	size, at int64
	open     func(offset int64) (io.ReadCloser, error)
	rc       io.ReadCloser
}

func (s *seekStream) Read(p []byte) (int, error) {
	if s.at >= s.size {
		return 0, io.EOF
	}
	if s.rc == nil {
		rc, err := s.open(s.at)
		if err != nil {
			return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to read a stored object").Err()
		}
		s.rc = rc
	}
	n, err := s.rc.Read(p)
	s.at += int64(n)
	return n, err
}

func (s *seekStream) Seek(offset int64, whence int) (int64, error) {
	switch whence {
	case io.SeekCurrent:
		offset += s.at
	case io.SeekEnd:
		offset += s.size
	}
	if offset < 0 {
		return 0, errors.New("media: negative position")
	}
	if offset != s.at {
		if err := s.Close(); err != nil {
			return 0, err
		}
		s.at = offset
	}
	return offset, nil
}

func (s *seekStream) Close() error {
	if s.rc == nil {
		return nil
	}
	rc := s.rc
	s.rc = nil
	return rc.Close()
}
