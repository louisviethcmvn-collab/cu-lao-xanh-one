/// Published Quy Nhơn / Bình Định tourism figures.
/// No official seasonal visitor forecast was found, so none is calculated.
const forecast = {
  area: 'Quy Nhơn, Bình Định',
  forecastAvailable: false,
  forecastNote:
    'Dự báo số lượng khách theo mùa tại Quy Nhơn chưa có số liệu công bố. Báo cáo không tự tính hay dùng số liệu ước tính.',
  seasonal: [
    {
      label: 'Nửa đầu năm 2024, Bình Định',
      value: '5,6 triệu lượt khách',
      amount: 5.6,
      note: 'Nửa đầu năm là giai đoạn khách đến đông nhất.',
      source: 'VnExpress 02/12/2024, dẫn báo cáo tổng kết du lịch; VOV 04/07/2024, dẫn Sở Du lịch Bình Định',
      year: 2024,
      url: 'https://vnexpress.net/ly-do-du-lich-binh-dinh-ky-luc-luot-khach-va-doanh-thu-4820841.html',
    },
    {
      label: 'Nửa cuối năm 2024, Bình Định',
      value: '3,6 triệu lượt khách',
      amount: 3.6,
      note: 'Giai đoạn thấp điểm, trùng mùa mưa.',
      source: 'VnExpress, 02/12/2024, dẫn báo cáo tổng kết du lịch',
      year: 2024,
      url: 'https://vnexpress.net/ly-do-du-lich-binh-dinh-ky-luc-luot-khach-va-doanh-thu-4820841.html',
    },
  ],
  pattern: [
    {
      season: 'Nửa đầu năm',
      note: 'Giai đoạn khách du lịch đến đông nhất.',
      source: 'VnExpress, dẫn báo cáo tổng kết du lịch Bình Định',
      year: 2024,
      url: 'https://vnexpress.net/ly-do-du-lich-binh-dinh-ky-luc-luot-khach-va-doanh-thu-4820841.html',
    },
    {
      season: 'Nửa cuối năm',
      note: 'Giai đoạn thấp điểm, trùng mùa mưa.',
      source: 'VnExpress, dẫn báo cáo tổng kết du lịch Bình Định',
      year: 2024,
      url: 'https://vnexpress.net/ly-do-du-lich-binh-dinh-ky-luc-luot-khach-va-doanh-thu-4820841.html',
    },
    {
      season: 'Quý I',
      note: 'Chưa phải mùa du lịch. Du lịch hè được dự kiến khởi động từ tháng 6.',
      source: 'VOV, họp báo UBND tỉnh Bình Định ngày 04/04/2025, phát biểu Phó Chủ tịch UBND tỉnh Lâm Hải Giang',
      year: 2025,
      url: 'https://vov.gov.vn/binh-dinh-don-hon-32-trieu-luot-khach-trong-quy-i-nam-2025-dtnew-1075885',
    },
    {
      season: 'Hè và cuối năm',
      note: 'Hè là quãng cao điểm hút khách. Cuối năm hạ nhiệt hơn đôi chút.',
      source: 'VnExpress, 18/06/2025',
      year: 2025,
      url: 'https://vnexpress.net/binh-dinh-don-6-5-trieu-khach-du-lich-trong-6-thang-4903218.html',
    },
  ],
  published: [
    {
      label: 'Cả năm 2024, Bình Định',
      value: '9,2 triệu lượt khách',
      source: 'Cục Du lịch Quốc gia Việt Nam, dẫn Hội nghị tổng kết Sở Du lịch Bình Định ngày 16/12/2024',
      year: 2024,
      url: 'https://thongke.tourism.vn/index.php/news/items/232',
    },
    {
      label: 'Quý I/2025, Bình Định',
      value: 'Trên 3,2 triệu lượt khách',
      source: 'VOV, dẫn UBND tỉnh Bình Định',
      year: 2025,
      url: 'https://vov.gov.vn/binh-dinh-don-hon-32-trieu-luot-khach-trong-quy-i-nam-2025-dtnew-1075885',
    },
    {
      label: '6 tháng đầu năm 2025, Bình Định',
      value: 'Hơn 6,5 triệu lượt khách',
      source: 'Tuổi Trẻ, dẫn UBND tỉnh Bình Định, 17/06/2025',
      year: 2025,
      url: 'https://tuoitre.vn/binh-dinh-don-hon-6-5-trieu-du-khach-thu-16-000-ti-dong-tu-du-lich-202506171727382.htm',
    },
  ],
  note:
    'Số liệu là của tỉnh Bình Định, trung tâm du lịch là Quy Nhơn. Các mốc quý và nửa năm thuộc những kỳ khác nhau, không cộng lại và không dùng để suy ra dự báo.',
};

function isSample(row) {
  return String(row.fullName || '').startsWith('MẪU');
}

function halfOf(arrival) {
  const month = Number(String(arrival || '').slice(5, 7));
  if (month >= 1 && month <= 6) return 'Nửa đầu năm, tháng 1–6';
  if (month >= 7 && month <= 12) return 'Nửa cuối năm, tháng 7–12';
  return 'Chưa rõ ngày đến';
}

function declarationSeasons(rows) {
  const real = rows.filter((row) => !isSample(row));
  const counts = {};
  for (const row of real) {
    const key = halfOf(row.arrival);
    counts[key] = (counts[key] || 0) + 1;
  }
  return {
    realCount: real.length,
    sampleCount: rows.length - real.length,
    counts,
    note:
      real.length === 0
        ? 'Chưa có khai báo thật để so sánh khách theo mùa. Dòng mẫu không được tính là khách thật.'
        : 'So sánh theo ngày đến của khai báo thật trên đảo, không phải số liệu du lịch Quy Nhơn. Dòng mẫu không được tính.',
  };
}

module.exports = { forecast, declarationSeasons };
