# Exams module (Phase 6)

Exams, marks entry, GPA results, merit lists and marksheet PDFs.
Code: `backend/internal/modules/exams/` (GPA engine: `exams/gpa`, PDF: `internal/platform/pdf`).

## Tables

| Table | Notes |
|---|---|
| `exams` | One class, one academic year, a name ("Half Yearly"); `status` draft / published. |
| `exam_subjects` | Copied from the class's subjects at creation: marks scheme (CQ/MCQ/practical full + pass) and `is_optional`. Scheme editable until marks exist. |
| `marks` | `enrollment_id` + `exam_subject_id` → `cq`, `mcq`, `practical` (null = not entered), `is_absent`. |
| `results` | Cached at publish: total, `gpa_x100` (5.00 → 500, no floats), letter, pass/fail, failed subjects, merit position, per-subject JSON (the marksheet). |

## GPA engine (`exams/gpa`, pure functions, table-driven tests)

- Subject percentage = obtained / full (floored): A+ 80–100 = 5.00, A 70–79 = 4.00, A- 60–69 = 3.50, B 50–59 = 3.00, C 40–49 = 2.00, D 33–39 = 1.00, F 0–32.
- **Part-wise pass**: every part with full marks must reach its pass mark, otherwise the subject is F. Absent = F.
- GPA = average of **compulsory** subjects. **Optional (4th) subject**: only the grade point above 2.00 is added; failing it never fails the student. Capped at 5.00.
- **Any compulsory F → GPA 0.00 (F).**
- Rounded to 2 decimals, half up, in integer hundredths.
- The optional subject is the class subject marked `is_optional`; a student with no marks for it simply doesn't take one.

## Endpoints (all under `/api/v1`)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/exams` (`?academic_year_id=&class_id=`) | exams:read / exams:write |
| GET / PUT / DELETE | `/exams/{id}` | read / write / write (draft, no marks) |
| PUT | `/exams/{id}/subjects/{examSubjectId}` | write |
| GET | `/exams/{id}/marks?exam_subject_id=&section_id=` | read |
| PUT | `/exams/{id}/marks` | marks:write + **assigned teacher** |
| POST | `/exams/{id}/publish` (`{allow_missing}`) | exams:publish |
| POST | `/exams/{id}/unlock` (`{reason}`) | exams:publish (audited) |
| GET | `/exams/{id}/results?section_id=` | read — merit list |
| GET | `/exams/{id}/results/{enrollmentId}` | read — marksheet JSON |
| GET | `/exams/{id}/results/{enrollmentId}/marksheet.pdf` | read — PDF |
| GET | `/student-results/{enrollmentId}` | read — profile tab |

Permissions: `exams:read` (admin, teacher), `exams:write` and `exams:publish` (admin), `marks:write` (admin, teacher).

## Rules

- **Marks entry by the assigned teacher only** (`staff.CanTeachSubject`); others get 403 `subject_not_assigned`. Users with `sections:all` (admins) can enter any subject.
- Teachers can view grids and results of any of their sections; other sections → 403 / 404.
- Each part must be 0..full; parts the subject lacks must be null.
- **Every marks change is audited** (one `marks.save` row per save with before/after of changed students). Re-saving identical values writes nothing.
- **Publishing** computes all results in one transaction, ranks each section, and **locks marks** (`exam_locked`). Missing marks block it (`marks_missing` with counts per subject) unless `allow_missing` (missing = absent).
- **Unlock** needs a reason, removes cached results and is audited (`exam.unlock`).
- Merit: passed first → higher GPA → higher total; ties share a position (1, 2, 2, 4).
- Status changes and marks saves lock the exam row (`FOR UPDATE`) so a publish and a save can't interleave.

## Marksheet PDF

`html/template` → headless Chrome (`chromedp`, `CHROME_URL`, docker service `headless-shell`). The Noto Sans
Bengali font (SIL OFL, `internal/platform/pdf/fonts/OFL.txt`) is embedded as a data URL, so Bangla conjuncts render correctly
even in the minimal Chrome image. If `CHROME_URL` is empty the PDF endpoint returns 503 `pdf_unavailable`.
CI starts `chromedp/headless-shell` as a service so the PDF tests run there too.

## Seed (Dhaka Model School)

"Half Yearly" for **Class 6 (published)** — merit list and marksheets are ready; roll 3 fails Mathematics MCQ to
show part-wise failure — and for **Class 9 (draft)** with marks entered, so publishing can be tried by hand.
