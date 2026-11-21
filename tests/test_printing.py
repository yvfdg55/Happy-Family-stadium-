import app as stadium
from conftest import add_client, insert_booking, login_as_admin


def test_booking_calendar_exposes_print_action(client):
    login_as_admin(client)

    response = client.get("/admin/booking")

    assert response.status_code == 200
    page = response.get_data(as_text=True)
    assert "طباعة التقويم" in page
    assert "data-print-trigger" in page
    assert "/static/js/print.js?v=1" in page


def test_booking_payments_offer_statement_and_individual_receipts(client):
    login_as_admin(client)
    client_id = add_client(name="عميل إيصال", phone="0790000001")
    booking_id = insert_booking(client_id, booking_date="2025-01-06")
    with stadium.app.app_context():
        db = stadium.get_db()
        db.execute(
            "INSERT INTO booking_payments (booking_id, amount) VALUES (?, ?)",
            (booking_id, 40),
        )
        db.commit()

    response = client.get(f"/admin/bookings/{booking_id}/payments")

    assert response.status_code == 200
    page = response.get_data(as_text=True)
    assert "طباعة كشف الدفعات" in page
    assert "إيصال / كشف دفعات الحجز" in page
    assert "data-print-payment" in page
    assert "طباعة الإيصال" in page


def test_financial_reports_expose_print_action_and_weekly_period(client):
    login_as_admin(client)

    response = client.get("/admin/reports")

    assert response.status_code == 200
    page = response.get_data(as_text=True)
    assert "طباعة التقارير المالية" in page
    assert "الفترة الأسبوعية:" in page
    assert "data-print-trigger" in page


def test_client_profile_prints_client_details_and_booking_history(client):
    login_as_admin(client)
    client_id = add_client(name="عميل للطباعة", phone="0790000002", notes="ملاحظة ظاهرة")
    insert_booking(client_id, booking_date="2025-01-06")

    response = client.get(f"/admin/clients/{client_id}")

    assert response.status_code == 200
    page = response.get_data(as_text=True)
    assert "طباعة ملف العميل" in page
    assert "عميل للطباعة" in page
    assert "ملاحظة ظاهرة" in page
    assert "سجل الحجوزات" in page
    assert "data-print-trigger" in page
