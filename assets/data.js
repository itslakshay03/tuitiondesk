/*
 * TuitionDesk — demo data
 * All students, phone numbers and payments below are fictional.
 * The seed is generated deterministically so the demo looks the same for every visitor.
 */
(function () {
  "use strict";

  // Small deterministic PRNG (mulberry32) so demo data never changes between visits.
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var rand = rng(20261216);
  function pick(list) { return list[Math.floor(rand() * list.length)]; }
  function between(min, max) { return Math.floor(rand() * (max - min + 1)) + min; }

  var STUDENTS = [
    ["Aarav Sharma", "Class 10", "Batch A", "Rohit Sharma", "9811023451", "2025-04-08", 3200],
    ["Diya Verma", "Class 9", "Batch A", "Sunita Verma", "9811023452", "2025-04-15", 2800],
    ["Kabir Nair", "Class 12", "Batch B", "Ramesh Nair", "9811023453", "2025-05-02", 4500],
    ["Ishita Rao", "Class 11", "Batch B", "Latha Rao", "9811023454", "2025-06-11", 4200],
    ["Vivaan Gupta", "Class 11", "Batch A", "Manish Gupta", "9811023455", "2025-07-01", 2400],
    ["Ananya Iyer", "Class 10", "Batch B", "Shalini Iyer", "9811023456", "2025-07-19", 3200],
    ["Reyansh Patel", "Class 10", "Batch C", "Bhavesh Patel", "9811023457", "2025-08-04", 2000],
    ["Myra Singh", "Class 12", "Batch A", "Kavita Singh", "9811023458", "2025-08-23", 4500],
    ["Aditya Joshi", "Class 9", "Batch C", "Prakash Joshi", "9811023459", "2025-09-09", 2800],
    ["Saanvi Desai", "Class 9", "Batch C", "Nilesh Desai", "9811023460", "2025-09-27", 1800],
    ["Arjun Mehta", "Class 11", "Batch A", "Deepak Mehta", "9811023461", "2025-10-13", 4200],
    ["Kiara Bose", "Class 10", "Batch A", "Sourav Bose", "9811023462", "2025-11-05", 3200],
    ["Dhruv Kulkarni", "Class 12", "Batch B", "Amit Kulkarni", "9811023463", "2025-11-21", 4500],
    ["Aadhya Reddy", "Class 11", "Batch B", "Srinivas Reddy", "9811023464", "2026-01-12", 2400],
    ["Rudra Yadav", "Class 9", "Batch A", "Vinod Yadav", "9811023465", "2026-02-02", 2800],
    ["Pari Chawla", "Class 10", "Batch A", "Ankit Chawla", "9811023466", "2026-03-16", 2000],
    ["Shaurya Menon", "Class 11", "Batch C", "Hari Menon", "9811023467", "2026-04-07", 4200],
    ["Navya Bhat", "Class 10", "Batch C", "Ganesh Bhat", "9811023468", "2026-05-25", 3200],
    ["Aryan Saxena", "Class 9", "Batch A", "Rakesh Saxena", "9811023469", "2026-06-15", 1800],
    ["Zara Khan", "Class 12", "Batch C", "Imran Khan", "9811023470", "2026-07-08", 4500],
    ["Vihaan Pillai", "Class 11", "Batch C", "Suresh Pillai", "9811023471", "2026-08-19", 2400],
    ["Meera Kapoor", "Class 9", "Batch B", "Rajiv Kapoor", "9811023472", "2026-09-30", 2800]
  ];

  var MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  var METHODS = ["UPI", "Cash", "Bank Transfer", "UPI", "UPI", "Card"];

  var PREFIXES = ["98", "99", "97", "96", "88", "87", "78", "70", "91", "89"];

  function fakePhone(index) {
    // Fictional 10-digit Indian mobile numbers, varied but never real-looking enough to dial.
    var prefix = PREFIXES[index % PREFIXES.length];
    var rest = "";
    for (var d = 0; d < 8; d++) rest += String(Math.floor(rand() * 10));
    return prefix + rest;
  }

  var students = STUDENTS.map(function (s, i) {
    return {
      id: "stu_" + String(i + 1).padStart(3, "0"),
      name: s[0],
      className: s[1],
      batch: s[2],
      parentName: s[3],
      phone: fakePhone(i),
      joinDate: s[5],
      monthlyFee: s[6]
    };
  });

  // Payment behaviour per student so the demo looks like a real tuition register:
  // most parents pay in full and on time, a few pay in parts, two are slow, two are behind.
  var CHRONIC = [3, 15];        // Kabir Nair, Pari Chawla
  var SLOW = [6, 12, 19];       // Reyansh Patel, Dhruv Kulkarni, Zara Khan
  var PARTIAL = [8, 17, 20];    // Aditya Joshi, Navya Bhat, Vihaan Pillai

  function profileOf(index) {
    if (CHRONIC.indexOf(index) > -1) return "chronic";
    if (SLOW.indexOf(index) > -1) return "slow";
    if (PARTIAL.indexOf(index) > -1) return "partial";
    return "regular";
  }

  var payments = [];
  var seq = 0;

  function addPayment(studentId, month, amount, day, method, note) {
    seq += 1;
    payments.push({
      id: "pay_" + String(seq).padStart(4, "0"),
      studentId: studentId,
      month: month,
      amount: amount,
      date: month + "-" + String(day).padStart(2, "0"),
      method: method,
      note: note || ""
    });
  }

  students.forEach(function (student, index) {
    var profile = profileOf(index);
    var fee = student.monthlyFee;
    var joinMonth = student.joinDate.slice(0, 7);

    MONTHS.forEach(function (month, mIndex) {
      if (month < joinMonth) return;
      var isCurrent = mIndex === MONTHS.length - 1;
      var roll = rand();

      if (profile === "regular") {
        if (isCurrent) {
          if (roll < 0.84) addPayment(student.id, month, fee, between(1, 14), pick(METHODS), "");
          else if (roll < 0.94) addPayment(student.id, month, Math.round((fee * 0.5) / 50) * 50, between(4, 14), pick(METHODS), "Part payment");
        } else {
          addPayment(student.id, month, fee, between(2, 10), pick(METHODS), "");
          if (roll < 0.1) addPayment(student.id, month, fee, between(14, 22), "UPI", "Advance for next month");
        }
        return;
      }

      if (profile === "partial") {
        if (isCurrent) {
          if (roll < 0.5) addPayment(student.id, month, fee, between(1, 12), pick(METHODS), "");
          else if (roll < 0.85) addPayment(student.id, month, Math.round((fee * 0.6) / 50) * 50, between(3, 13), pick(METHODS), "Part payment");
        } else if (roll < 0.6) {
          addPayment(student.id, month, fee, between(3, 12), pick(METHODS), "");
        } else {
          addPayment(student.id, month, Math.round((fee * 0.6) / 50) * 50, between(5, 18), pick(METHODS), "Part payment");
        }
        return;
      }

      if (profile === "slow") {
        if (isCurrent) {
          if (roll < 0.6) addPayment(student.id, month, fee, between(8, 15), pick(METHODS), "");
          else if (roll < 0.78) addPayment(student.id, month, Math.round((fee * 0.5) / 50) * 50, between(6, 15), pick(METHODS), "Part payment");
        } else {
          addPayment(student.id, month, fee, between(14, 27), pick(METHODS), "Paid late");
        }
        return;
      }

      // chronic: pays most months in parts, and the last two months are unpaid
      if (mIndex >= MONTHS.length - 2) return;
      if (roll < 0.55) addPayment(student.id, month, Math.round((fee * 0.5) / 50) * 50, between(6, 20), "Cash", "Part payment");
      else addPayment(student.id, month, fee, between(10, 25), pick(METHODS), "Paid late");
    });
  });

  window.TuitionDeskSeed = {
    version: 1,
    settings: {
      teacherName: "Demo Teacher",
      centreName: "Bright Path Tuition Centre",
      upiId: "brightpath@okhdfcbank",
      reminderNote: "Please pay before the 10th of the month.",
      theme: "light"
    },
    students: students,
    payments: payments
  };
})();
