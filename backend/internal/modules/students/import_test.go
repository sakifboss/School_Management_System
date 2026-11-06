package students_test

import (
	"bytes"
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

const goodCSV = "\xEF\xBB\xBF" + `full_name,full_name_bn,gender,class,section,roll,guardian_name,guardian_phone,guardian_relation,date_of_birth,blood_group
Rafiq Islam,রফিক ইসলাম,male,Class 6,A,1,Jamal Islam,01711100001,father,2014-02-01,B+
Sumaiya Islam,,female,class 6,a,2,Jamal Islam,01711100001,father,,
Tanvir Ahmed,,Male,Class 7,B,1,Rokeya Begum,+8801711100002,mother,,
`

func TestImportAndDocuments(t *testing.T) {
	e := newEnv(t)

	t.Run("dry run validates without writing", func(t *testing.T) {
		s := e.newSchool(t)
		res, err := e.st.ImportStudents(s.ctx, strings.NewReader(goodCSV), students.ImportOptions{DryRun: true})
		require.NoError(t, err)
		assert.True(t, res.DryRun)
		assert.Equal(t, 3, res.TotalRows)
		assert.Equal(t, 3, res.ValidRows)
		assert.Zero(t, res.Created)
		assert.Empty(t, res.Errors)

		_, total, err := e.st.ListStudents(s.ctx, students.ListFilter{}, page)
		require.NoError(t, err)
		assert.Zero(t, total)
	})

	t.Run("import creates students; siblings share one guardian", func(t *testing.T) {
		s := e.newSchool(t)
		res, err := e.st.ImportStudents(s.ctx, strings.NewReader(goodCSV), students.ImportOptions{})
		require.NoError(t, err)
		assert.Equal(t, 3, res.Created)

		list, total, err := e.st.ListStudents(s.ctx, students.ListFilter{SectionID: &s.c6A}, page)
		require.NoError(t, err)
		assert.EqualValues(t, 2, total)
		assert.Equal(t, "Rafiq Islam", list[0].FullName)
		assert.Equal(t, "রফিক ইসলাম", list[0].FullNameBn)
		assert.Equal(t, "B+", list[0].BloodGroup)
		assert.Equal(t, "20260001", list[0].StudentCode)

		gs, gTotal, err := e.st.ListGuardians(s.ctx, "", page)
		require.NoError(t, err)
		assert.EqualValues(t, 2, gTotal, "Jamal is created once for both children")
		var jamal uuid.UUID
		for _, g := range gs {
			if g.FullName == "Jamal Islam" {
				jamal = g.ID
			}
		}
		_, kids, err := e.st.GetGuardian(s.ctx, jamal)
		require.NoError(t, err)
		assert.Len(t, kids, 2)
	})

	t.Run("an existing guardian is reused by phone", func(t *testing.T) {
		s := e.newSchool(t)
		existing := e.admit(t, s, "Older Sibling", s.c7A, 5, "01711100001")
		_, err := e.st.ImportStudents(s.ctx, strings.NewReader(goodCSV), students.ImportOptions{})
		require.NoError(t, err)
		_, kids, err := e.st.GetGuardian(s.ctx, existing.Guardians[0].ID)
		require.NoError(t, err)
		assert.Len(t, kids, 3)
	})

	t.Run("row errors are all reported and nothing is written", func(t *testing.T) {
		s := e.newSchool(t)
		e.admit(t, s, "Holder", s.c6A, 3, "01911100009")
		csv := `full_name,gender,class,section,roll,guardian_name,guardian_phone,student_code,date_of_birth
Ok Student,male,Class 6,A,1,G One,01711200001,,
,female,Class 6,A,2,G Two,01711200002,,
Bad Gender,robot,Class 6,A,4,G Three,01711200003,,
Bad Section,male,Class 6,Z,1,G Four,01711200004,,
Dup Roll,male,Class 6,A,1,G Five,01711200005,,
Taken Roll,male,Class 6,A,3,G Six,12345,,
Bad Date,male,Class 6,B,1,G Seven,01711200007,,03/02/2014
Code A,male,Class 6,B,2,G Eight,01711200008,X1,
Code B,male,Class 6,B,3,G Nine,01711200009,X1,
`
		res, err := e.st.ImportStudents(s.ctx, strings.NewReader(csv), students.ImportOptions{})
		require.NoError(t, err, "row problems are returned in the result, not as an error")
		assert.Zero(t, res.Created)
		assert.Equal(t, 9, res.TotalRows)
		assert.Equal(t, 2, res.ValidRows, "rows 2 and 9 have no errors; the file still isn't imported")

		got := map[string]bool{}
		for _, re := range res.Errors {
			got[fmt.Sprintf("%s@%d", re.Field, re.Row)] = true
		}
		for _, want := range []string{
			"full_name@3", "gender@4", "section@5", "roll@6", "roll@7", "guardian_phone@7", "date_of_birth@8", "student_code@10",
		} {
			assert.True(t, got[want], "missing error %s in %+v", want, res.Errors)
		}
		assert.Equal(t, 3, res.Errors[0].Row, "errors are sorted by row")

		_, total, err := e.st.ListStudents(s.ctx, students.ListFilter{}, page)
		require.NoError(t, err)
		assert.EqualValues(t, 1, total, "only the pre-existing student")
	})

	t.Run("admission numbers already in the database", func(t *testing.T) {
		s := e.newSchool(t)
		in := admission("Has Code", s.c6.ID, s.c6A, 1, newGuardian("G", "01711300001"))
		in.StudentCode = "OLD-1"
		_, err := e.st.Admit(s.ctx, in)
		require.NoError(t, err)

		csv := "full_name,gender,class,section,roll,guardian_name,guardian_phone,student_code\nNew,male,Class 6,A,2,G2,01711300002,OLD-1\n"
		res, err := e.st.ImportStudents(s.ctx, strings.NewReader(csv), students.ImportOptions{})
		require.NoError(t, err)
		require.Len(t, res.Errors, 1)
		assert.Equal(t, students.RowError{Row: 2, Field: "student_code", Message: "is already used by another student"}, res.Errors[0])
		assert.Zero(t, res.ValidRows, "the code found in the database makes its row invalid")
	})

	t.Run("file level problems", func(t *testing.T) {
		s := e.newSchool(t)
		cases := map[string]string{
			"empty":          "",
			"header only":    "full_name,gender,class,section,roll,guardian_name,guardian_phone\n",
			"missing column": "full_name,gender,class,section,roll\nA,male,Class 6,A,1\n",
			"unknown column": "full_name,gender,class,section,roll,guardian_name,guardian_phone,favourite_food\n",
		}
		for name, body := range cases {
			t.Run(name, func(t *testing.T) {
				_, err := e.st.ImportStudents(s.ctx, strings.NewReader(body), students.ImportOptions{})
				assert.Equal(t, httpx.CodeValidation, errCode(t, err))
				assert.Contains(t, details(err), "file")
			})
		}
	})

	t.Run("documents: upload, open, delete", func(t *testing.T) {
		s := e.newSchool(t)
		p := e.admit(t, s, "Doc Kid", s.c6A, 1, "01711400001")
		pdf := []byte("%PDF-1.4 fake pdf body")

		doc, err := e.st.UploadDocument(s.ctx, p.ID, students.DocumentUpload{
			Kind: "birth_certificate", FileName: `C:\Users\me\Birth Cert.PDF`, ContentType: "application/pdf",
			Size: int64(len(pdf)), Body: bytes.NewReader(pdf),
		})
		require.NoError(t, err)
		assert.Equal(t, "Birth Cert.pdf", doc.FileName, "path stripped, extension from real type")
		assert.EqualValues(t, len(pdf), doc.SizeBytes)

		got, rc, err := e.st.OpenDocument(s.ctx, p.ID, doc.ID)
		require.NoError(t, err)
		body, _ := io.ReadAll(rc)
		require.NoError(t, rc.Close())
		assert.Equal(t, pdf, body)
		assert.Equal(t, "application/pdf", got.ContentType)

		prof, err := e.st.GetStudent(s.ctx, p.ID)
		require.NoError(t, err)
		assert.Len(t, prof.Documents, 1)

		require.NoError(t, e.st.DeleteDocument(s.ctx, p.ID, doc.ID))
		_, _, err = e.st.OpenDocument(s.ctx, p.ID, doc.ID)
		assert.Equal(t, "document_not_found", errCode(t, err))
	})

	t.Run("documents: validation and isolation", func(t *testing.T) {
		s, other := e.newSchool(t), e.newSchool(t)
		p := e.admit(t, s, "Doc Kid", s.c6A, 1, "01711400002")
		up := func(kind, ct string, size int) error {
			_, err := e.st.UploadDocument(s.ctx, p.ID, students.DocumentUpload{
				Kind: kind, FileName: "x", ContentType: ct, Size: int64(size), Body: bytes.NewReader(make([]byte, size)),
			})
			return err
		}
		assert.Contains(t, details(up("passport", "application/pdf", 10)), "kind")
		assert.Contains(t, details(up("photo", "text/html", 10)), "file")
		assert.Contains(t, details(up("photo", "image/png", students.MaxDocumentBytes+1)), "file")

		_, err := e.st.UploadDocument(s.ctx, uuid.New(), students.DocumentUpload{Kind: "photo", ContentType: "image/png", Size: 3, Body: strings.NewReader("png")})
		assert.Equal(t, "student_not_found", errCode(t, err))

		doc, err := e.st.UploadDocument(s.ctx, p.ID, students.DocumentUpload{Kind: "photo", FileName: "me.png", ContentType: "image/png", Size: 3, Body: strings.NewReader("png")})
		require.NoError(t, err)
		_, _, err = e.st.OpenDocument(other.ctx, p.ID, doc.ID)
		assert.Equal(t, "document_not_found", errCode(t, err))
		assert.Equal(t, "document_not_found", errCode(t, e.st.DeleteDocument(other.ctx, p.ID, doc.ID)))
	})
}
