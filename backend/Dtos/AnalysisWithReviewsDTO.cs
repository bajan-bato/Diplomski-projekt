namespace backend.Dtos
{
    public class AnalysisWithReviewsDTO
    {
        public AnalysisDTO analysis { get; set; } = null!;

        public int analysisNumber { get; set; }

        public List<ReviewDTO> reviews { get; set; } = null!;
    }
}
